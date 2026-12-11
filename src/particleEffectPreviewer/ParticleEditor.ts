// ParticleEditor.ts: the particle effect editor (#192), mountable in any element (`/particles.html` fills the page
// with it; the entity editor can embed it for an entity's effect). Edits the hand-editable JSON files in
// src/config/particles/ (`ParticleEffectData`) and previews them live with the game's own particle code.
//
// Output: under `npm run dev` Save writes the file back into the repo (the dev server's /__editor/save route, see
// vite.config.ts); everywhere, Copy and Download give the JSON, and Load opens a file. Unsaved edits survive a reload
// (localStorage) until saved or reverted.

import './editor.css';
import { ParticleEffectFiles, toEffectOptions } from '../config/ParticleEffectsConfig';
import { HardcoreConfig } from '../config/HardcoreConfig';
import {
    CURVE_PROPS, PARTICLE_TEXTURES, formatJson, orderEffect, validateParticleEffect,
    type ChannelVarianceData, type CurveProp, type ParticleEffectData, type ParticleOptionsData, type VarianceData,
} from '../particles/ParticleEffectData';
import { PARTICLE_EFFECT_TYPES } from '../particles/types';
import { CurveEditor, el, numberInput } from './CurveEditor';
import {
    readTint, readTrack, setField, tintVarianceFields, varianceFields, varianceOf, writeTint, writeTrack,
} from './EditorModel';
import { Preview, type EmitterMotion, type PreviewSettings } from './Preview';
import { TintEditor } from './TintEditor';

export interface ParticleEditorOptions {
    /** The effects to edit, by name. Default: every file in src/config/particles/. */
    effects?: Readonly<Record<string, ParticleEffectData>>;
    /** The effect shown first. Default: `?effect=<name>`, else the first. */
    initial?: string;
    /** Called after every edit with the effect's name and its new data. */
    onChange?: (name: string, data: ParticleEffectData) => void;
    /** Hides the effect picker, New and Load (an embedding page picks the effect with `select`). */
    embedded?: boolean;
}

export interface ParticleEditorHandle {
    select(name: string): void;
    /** The working data of an effect (edited or not). */
    getData(name: string): ParticleEffectData | undefined;
    destroy(): void;
}

const STORAGE_KEY = 'echoes-particle-editor';
const SAVE_ROUTE = '/__editor/save';
const NAME_RE = /^[A-Z][A-Za-z0-9]*$/;
const CURVE_HELP: Record<CurveProp, string> = {
    alpha: 'Opacity over life (0 to 1).',
    scaleX: 'Multiplies the width over life.',
    scaleY: 'Multiplies the height over life.',
    speed: 'px/s over life, along the particle\'s heading.',
    rotation: 'Degrees turned over life (added to the spawn rotation).',
};
/** Notes on effects whose look the game changes at play time. */
const PLAY_TIME_NOTES: Record<string, string> = {
    PlayerTrail: 'In game the skin\'s trail colours replace this tint, and the trail\'s maxAge grows with progress.',
    GateDissolve: 'In game each gate pair\'s colour replaces this tint.',
};

const DEFAULT_SETTINGS: PreviewSettings = {
    motion: 'still', moveSpeed: 120, zoom: HardcoreConfig.startZoom, timeScale: 1, gameLook: true, loopEvery: 0.6,
    background: 0x000000, showEmitter: true,
};

export async function mountParticleEditor(host: HTMLElement, opts: ParticleEditorOptions = {}): Promise<ParticleEditorHandle> {
    const editor = new ParticleEditor(host, opts);
    await editor.init();
    return {
        select: name => editor.select(name),
        getData: name => editor.working[name],
        destroy: () => editor.destroy(),
    };
}

class ParticleEditor {
    /** The files as loaded (what Revert goes back to). */
    private readonly saved: Record<string, ParticleEffectData>;
    readonly working: Record<string, ParticleEffectData>;
    private readonly dirty = new Set<string>();
    private name = '';
    private data!: ParticleEffectData;
    private preview!: Preview;
    private settings: PreviewSettings = { ...DEFAULT_SETTINGS };
    private readonly canSave = import.meta.env.DEV;

    private readonly root = el('div', 'pe');
    private readonly picker = document.createElement('select');
    private readonly status = el('span', 'pe-status');
    private readonly fields = el('div', 'pe-fields');
    private readonly view = el('div', 'pe-view');
    private readonly stats = el('div', 'pe-stats');
    private readonly text = document.createElement('textarea');
    private readonly errors = el('div', 'pe-errors');
    private statsTimer = 0;
    private motionSpeed?: HTMLInputElement;
    private loopDelay?: HTMLInputElement;

    constructor(private readonly host: HTMLElement, private readonly opts: ParticleEditorOptions) {
        const files = opts.effects ?? ParticleEffectFiles;
        this.saved = structuredClone({ ...files }) as Record<string, ParticleEffectData>;
        this.working = structuredClone(this.saved);
        if (!opts.embedded) this.restoreUnsaved();
    }

    async init(): Promise<void> {
        this.buildShell();
        this.host.appendChild(this.root);
        this.preview = await Preview.create(this.view, this.settings);
        const names = Object.keys(this.working);
        const asked = this.opts.initial ?? new URLSearchParams(location.search).get('effect') ?? '';
        this.select(asked in this.working ? asked : names[0]);
        this.statsTimer = window.setInterval(() => {
            this.stats.textContent = `${this.preview.alive} / ${this.preview.capacity} particles · ${this.preview.fps} fps`;
        }, 250);
    }

    destroy(): void {
        clearInterval(this.statsTimer);
        this.preview.destroy();
        this.root.remove();
    }

    select(name: string): void {
        if (!(name in this.working)) return;
        this.name = name;
        this.data = this.working[name];
        this.picker.value = name;
        if (!this.opts.embedded) {
            const url = new URL(location.href);
            url.searchParams.set('effect', name);
            history.replaceState(null, '', url);
        }
        this.buildFields();
        this.setText();
        this.showPreview(true);
        this.refreshStatus();
    }

    // ---- Shell ----

    private buildShell(): void {
        const bar = el('div', 'pe-bar');
        const title = el('b', 'pe-title', 'Particle editor');
        this.picker.title = 'Effect (one file in src/config/particles/)';
        this.picker.addEventListener('change', () => this.select(this.picker.value));
        this.fillPicker();

        const button = (label: string, title: string, fn: () => void) => {
            const b = el('button', undefined, label);
            b.title = title;
            b.addEventListener('click', fn);
            return b;
        };
        const save = button('Save', 'Write src/config/particles/<name>.json (npm run dev only)', () => void this.save());
        save.disabled = !this.canSave;
        if (!this.canSave) save.title = 'Saving into the repo works under npm run dev; here use Copy or Download';
        const items: HTMLElement[] = [title];
        if (!this.opts.embedded) items.push(this.picker, button('New', 'Copy this effect under a new name', () => this.duplicate()));
        items.push(
            button('Revert', 'Throw away unsaved edits to this effect', () => this.revert()),
            save,
            button('Copy JSON', 'Copy the file\'s text', () => void navigator.clipboard.writeText(fileText(this.data)).then(() => this.flash('Copied'))),
            button('Download', 'Download <name>.json', () => this.download()),
        );
        if (!this.opts.embedded) items.push(button('Load', 'Open a .json file into the editor', () => this.load()));
        items.push(this.status);
        bar.append(...items);

        const viewWrap = el('div', 'pe-viewwrap');
        viewWrap.append(this.view, this.previewControls(), this.stats);

        const jsonPane = el('div', 'pe-json');
        const jsonHead = el('div', 'pe-sec', 'File');
        const hint = el('div', 'pe-hint', 'Edit the JSON directly: it applies as you type once it parses and checks out.');
        this.text.spellcheck = false;
        let timer = 0;
        this.text.addEventListener('input', () => {
            clearTimeout(timer);
            timer = window.setTimeout(() => this.applyText(), 250);
        });
        jsonPane.append(jsonHead, hint, this.text, this.errors);

        this.root.append(bar, this.fields, viewWrap, jsonPane);
        // Typing in the editor must never reach a game input listener on the page
        this.root.addEventListener('keydown', e => e.stopPropagation());
    }

    private fillPicker(): void {
        this.picker.replaceChildren(...Object.keys(this.working).sort().map(n => {
            const used = (PARTICLE_EFFECT_TYPES as readonly string[]).includes(n);
            return new Option(`${n}${this.dirty.has(n) ? ' *' : ''}${used ? '' : ' (not used in game yet)'}`, n);
        }));
        this.picker.value = this.name;
    }

    private previewControls(): HTMLElement {
        const c = el('div', 'pe-controls');
        const set = (patch: Partial<PreviewSettings>) => {
            this.settings = { ...this.settings, ...patch };
            this.preview.apply(this.settings);
        };
        const motion = document.createElement('select');
        motion.title = 'How the emitter moves in the preview (a trail needs a moving emitter to look like one)';
        for (const [v, label] of [['still', 'Still emitter'], ['orbit', 'Orbiting'], ['sweep', 'Sweeping'], ['pointer', 'Follows pointer']]) motion.add(new Option(label, v));
        motion.value = this.settings.motion;
        motion.addEventListener('change', () => {
            set({ motion: motion.value as EmitterMotion });
            this.refreshControls();
        });
        const slider = (label: string, min: number, max: number, step: number, value: number, fn: (v: number) => void, unit = '') => {
            const wrap = el('label', 'pe-slider');
            const input = document.createElement('input');
            input.type = 'range';
            Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
            const out = el('span', undefined, `${value}${unit}`);
            input.addEventListener('input', () => {
                out.textContent = `${input.value}${unit}`;
                fn(Number(input.value));
            });
            wrap.append(label, input, out);
            return Object.assign(wrap, { input });
        };
        const check = (label: string, value: boolean, fn: (v: boolean) => void) => {
            const wrap = el('label', 'pe-check');
            const input = document.createElement('input');
            input.type = 'checkbox';
            input.checked = value;
            input.addEventListener('change', () => fn(input.checked));
            wrap.append(input, label);
            return wrap;
        };
        const bg = document.createElement('select');
        for (const [v, label] of [['0', 'Black'], ['1316379', 'Cave grey'], ['3355443', 'Mid grey']]) bg.add(new Option(label, v));
        bg.title = 'Background';
        bg.addEventListener('change', () => set({ background: Number(bg.value) }));
        const replay = el('button', undefined, 'Replay');
        replay.title = 'Restart the effect (or click the preview)';
        replay.addEventListener('click', () => this.preview.replay());
        const speed = slider('speed', 0, 600, 10, this.settings.moveSpeed, v => set({ moveSpeed: v }), ' px/s');
        const loop = slider('loop', 0, 3, 0.1, this.settings.loopEvery, v => set({ loopEvery: v }), ' s');
        this.motionSpeed = speed.input;
        this.loopDelay = loop.input;
        c.append(
            motion,
            speed,
            tip(slider('zoom', 0.5, 4, 0.1, this.settings.zoom, v => set({ zoom: v }), 'x'), 'Camera zoom. 1.8x is how a cave starts in game'),
            tip(slider('time', 0.1, 2, 0.05, this.settings.timeScale, v => set({ timeScale: v }), 'x'), 'Playback speed of the preview (slow it down to study a burst)'),
            loop,
            tip(check('Bloom + CRT', this.settings.gameLook, v => set({ gameLook: v })), 'The game\'s glow and screen filter, as players see it'),
            tip(check('Emitter', this.settings.showEmitter, v => set({ showEmitter: v })), 'Show a small crosshair where the emitter is'),
            bg, replay,
        );
        return c;
    }

    /** Speed moves only an orbiting or sweeping emitter; loop replays only an effect that ends (a burst or a duration). */
    private refreshControls(): void {
        if (!this.motionSpeed || !this.loopDelay) return;
        const moving = this.settings.motion === 'orbit' || this.settings.motion === 'sweep';
        this.motionSpeed.disabled = !moving;
        this.motionSpeed.parentElement!.title = moving ? 'Emitter speed' : 'Emitter speed: pick Orbiting or Sweeping to use it';
        const ends = !!this.data?.burstCount || this.data?.duration !== undefined;
        this.loopDelay.disabled = !ends;
        this.loopDelay.parentElement!.title = ends ? 'Replay this long after the effect ends' : 'Replay delay: only for effects that end (a burst count or a duration)';
    }

    // ---- Fields ----

    private buildFields(): void {
        const f = this.fields;
        f.replaceChildren();
        const note = PLAY_TIME_NOTES[this.name];
        if (note) f.append(el('div', 'pe-note', note));
        if (!(PARTICLE_EFFECT_TYPES as readonly string[]).includes(this.name)) {
            f.append(el('div', 'pe-note', `Not used in game yet: add '${this.name}' to PARTICLE_EFFECT_TYPES (src/particles/types.ts) and play it by name.`));
        }

        // Emitter
        f.append(el('div', 'pe-sec', 'Emitter'));
        const tex = document.createElement('select');
        for (const t of PARTICLE_TEXTURES) tex.add(new Option(t, t));
        tex.value = this.data.texture;
        tex.addEventListener('change', () => this.edit({ ...this.data, texture: tex.value as ParticleEffectData['texture'] }));
        f.append(row('texture', tex));
        const blend = document.createElement('select');
        blend.add(new Option('normal', 'normal'));
        blend.add(new Option('add (glow)', 'add'));
        blend.value = this.data.blendMode ?? 'normal';
        blend.addEventListener('change', () => this.edit(setField(this.data, 'blendMode', blend.value === 'add' ? 'add' : undefined)));
        f.append(row('blend', blend));
        const top = (key: keyof ParticleEffectData, label: string, help: string, step = 1, placeholder?: string) =>
            f.append(row(label, numberInput(this.data[key] as number | undefined,
                v => this.edit(setField(this.data, key, v)), { step, placeholder, title: help })));
        top('emitPerSecond', 'emit / s', 'Particles emitted per second (default 30)', 1, '30');
        top('maxParticles', 'max particles', 'Pool size: emits beyond it are skipped (default 100, or burstCount)', 1, '100');
        top('burstCount', 'burst count', 'One-shot: emit this many at once on play, then stop. Blank = continuous', 1, 'none');
        top('duration', 'duration s', 'Stop emitting after this many seconds. Blank = forever', 0.1, 'forever');
        top('emitAngle', 'angle °', 'Emit heading, degrees (0 = right, 90 = up)', 5, '0');
        top('spreadAmount', 'spread °', 'Headings spread over this many degrees around the angle (360 = all round)', 5, '0');
        top('emitRotationSpeed', 'spin °/s', 'Turns the emit angle over time', 5, '0');
        const cw = document.createElement('input');
        cw.type = 'checkbox';
        cw.checked = this.data.emitRotateClockwise ?? true;
        cw.addEventListener('change', () => this.edit(setField(this.data, 'emitRotateClockwise', cw.checked ? undefined : false)));
        f.append(row('spin clockwise', cw));
        top('maxPoolSize', 'pool cap', 'Most copies of this effect alive at once in game (default 20)', 1, '20');

        // Particle
        f.append(el('div', 'pe-sec', 'Particle'));
        const opt = (key: keyof ParticleOptionsData, help: string, step = 0.1, placeholder?: string) =>
            numberInput(this.data.particleOptions[key] as number | undefined, v => this.editOpts(setField(this.opts_(), key, v)), { step, placeholder, title: help });
        const varOf = (key: keyof ParticleOptionsData) =>
            varianceControl(this.opts_()[key] as VarianceData | undefined, v => this.editOpts(setField(this.opts_(), key, v)));
        f.append(row('life s', opt('maxAge', 'Seconds a particle lives'), varOf('maxAgeVariance')));
        f.append(row('width px', opt('width', 'Size at scale 1, px', 1), varOf('widthVariance')));
        f.append(row('height px', opt('height', 'Size at scale 1, px', 1), varOf('heightVariance')));

        const o = this.opts_();
        const dir = el('span', 'pe-inline');
        const dirOn = document.createElement('input');
        dirOn.type = 'checkbox';
        dirOn.checked = o.endDirection !== undefined;
        dirOn.title = 'Turn toward a heading over life (off: keep the emitted heading)';
        const dx = numberInput(o.endDirection?.x, () => setDir(), { step: 0.1, title: 'x (right +)' });
        const dy = numberInput(o.endDirection?.y, () => setDir(), { step: 0.1, title: 'y (down +)' });
        const setDir = () => this.editOpts(setField(this.opts_(), 'endDirection', dirOn.checked ? { x: Number(dx.value) || 0, y: Number(dy.value) || 0 } : undefined));
        dirOn.addEventListener('change', setDir);
        dir.append(dirOn, dx, dy);
        f.append(row('turn toward', dir));

        const spawn = el('span', 'pe-inline');
        const sr = numberInput(o.spawn?.radius, () => setSpawn(), { step: 1, placeholder: 'at emitter', title: 'Born on a disc of this radius, px (blank: at the emitter)' });
        const si = numberInput(o.spawn?.innerRadius, () => setSpawn(), { step: 1, placeholder: 'inner', title: 'Inner radius, px (a ring)' });
        const sd = document.createElement('select');
        for (const d of ['emit', 'outward', 'inward', 'tangent']) sd.add(new Option(d, d));
        sd.value = o.spawn?.direction ?? 'emit';
        sd.title = 'Starting heading';
        sd.addEventListener('change', () => setSpawn());
        const setSpawn = () => {
            const radius = sr.value === '' ? undefined : Number(sr.value);
            const inner = si.value === '' ? undefined : Number(si.value);
            this.editOpts(setField(this.opts_(), 'spawn', radius === undefined ? undefined
                : { radius, ...(inner ? { innerRadius: inner } : {}), ...(sd.value !== 'emit' ? { direction: sd.value } : {}) }));
        };
        spawn.append(sr, si, sd);
        f.append(row('spawn shape', spawn));

        const rot = el('span', 'pe-inline');
        const rmin = numberInput(o.spawnRotation?.min, () => setRot(), { step: 15, placeholder: 'min °' });
        const rmax = numberInput(o.spawnRotation?.max, () => setRot(), { step: 15, placeholder: 'max °' });
        const setRot = () => this.editOpts(setField(this.opts_(), 'spawnRotation', rmin.value === '' && rmax.value === '' ? undefined
            : { min: Number(rmin.value) || 0, max: Number(rmax.value) || 0 }));
        rot.append(rmin, rmax);
        f.append(row('spawn rotation', rot));

        // Over life
        f.append(el('div', 'pe-sec', 'Over a particle\'s life'));
        f.append(el('div', 'pe-hint', 'Drag keys; double-click to add one; right-click or Delete removes it; Shift snaps. t: 0 birth, 1 death. A straight line stays a start / end pair in the file.'));
        for (const prop of CURVE_PROPS) f.append(this.curveSection(prop));
        f.append(this.tintSection());

        // Note
        f.append(el('div', 'pe-sec', 'Note'));
        const noteBox = document.createElement('textarea');
        noteBox.className = 'pe-notebox';
        noteBox.placeholder = 'Free text kept in the file (what it is for, where it plays)';
        noteBox.value = this.data.note ?? '';
        noteBox.addEventListener('change', () => this.edit(setField(this.data, 'note', noteBox.value.trim() || undefined)));
        f.append(noteBox);
    }

    private curveSection(prop: CurveProp): HTMLElement {
        const sec = el('div', 'pe-track');
        const head = el('div', 'pe-trackhead');
        const badge = el('span', 'pe-badge');
        badge.title = 'How the file holds it: "start / end" is a straight line from birth to death; it becomes a "curve" once you bend it (add a key or an ease); "default" means the file leaves it out.';
        head.append(el('b', undefined, prop), badge, el('span', 'pe-hint', CURVE_HELP[prop]));
        const vars = el('div', 'pe-vars');
        const refresh = () => {
            const track = readTrack(this.opts_(), prop);
            badge.textContent = track.form === 'curve' ? 'curve' : track.form === 'pair' ? 'start / end' : 'default';
            vars.replaceChildren(...varianceFields(this.opts_(), prop).map(({ field, label }) => row(label,
                varianceControl((this.opts_() as unknown as Record<string, VarianceData | undefined>)[field],
                    v => this.editOpts(setField(this.opts_(), field, v))))));
        };
        const curve = new CurveEditor((keys, done) => {
            this.editOpts(writeTrack(this.opts_(), prop, keys), !done);
            if (done) refresh();
        });
        curve.set(readTrack(this.opts_(), prop).keys);
        refresh();
        sec.append(head, curve.root, vars);
        return sec;
    }

    private tintSection(): HTMLElement {
        const sec = el('div', 'pe-track');
        const head = el('div', 'pe-trackhead');
        const badge = el('span', 'pe-badge');
        badge.title = 'How the file holds it: "start / end" is two colours (startTint, endTint); it becomes a "curve" once you add a key or an ease; "default" = white.';
        head.append(el('b', undefined, 'tint'), badge, el('span', 'pe-hint', 'Colour over life. Click a stop under the bar to edit it; drag it to move; double-click the bar to add one.'));
        const vars = el('div', 'pe-vars');
        const refresh = () => {
            const track = readTint(this.opts_());
            badge.textContent = track.form === 'curve' ? 'curve' : track.form === 'pair' ? 'start / end' : 'default';
            vars.replaceChildren(...tintVarianceFields(this.opts_()).map(({ field, label }) => row(label,
                channelVarianceControl((this.opts_() as unknown as Record<string, ChannelVarianceData | undefined>)[field],
                    v => this.editOpts(setField(this.opts_(), field, v))))));
        };
        const tint = new TintEditor((keys, done) => {
            this.editOpts(writeTint(this.opts_(), keys), !done);
            if (done) refresh();
        });
        tint.set(readTint(this.opts_()).keys);
        refresh();
        sec.append(head, tint.root, vars);
        return sec;
    }

    // ---- Edits ----

    private opts_(): ParticleOptionsData {
        return this.data.particleOptions;
    }

    private editOpts(o: ParticleOptionsData, live = false): void {
        this.edit({ ...this.data, particleOptions: o }, live);
    }

    /** `live`: mid-drag, so the preview and file text follow but nothing heavier runs. */
    private edit(data: ParticleEffectData, live = false): void {
        const before = this.data;
        this.data = data;
        this.working[this.name] = data;
        this.setText();
        this.showPreview(needsRebuild(before, data));
        if (!live) {
            this.markDirty();
            this.opts.onChange?.(this.name, data);
        }
    }

    private applyText(): void {
        let parsed: unknown;
        try {
            parsed = JSON.parse(this.text.value);
        } catch (e) {
            this.errors.textContent = `Not valid JSON yet: ${e instanceof Error ? e.message : e}`;
            return;
        }
        const errs = validateParticleEffect(parsed);
        if (errs.length) {
            this.errors.textContent = errs.join('\n');
            return;
        }
        const before = this.data;
        this.data = parsed as ParticleEffectData;
        this.working[this.name] = this.data;
        this.buildFields();
        this.showPreview(needsRebuild(before, this.data));
        this.markDirty();
        this.opts.onChange?.(this.name, this.data);
    }

    private setText(): void {
        if (document.activeElement !== this.text) this.text.value = fileText(this.data);
    }

    private showPreview(rebuild: boolean): void {
        this.refreshControls();
        const errs = validateParticleEffect(this.data);
        this.errors.textContent = errs.join('\n');
        if (errs.length) return;
        try {
            this.preview.show(toEffectOptions(this.data, this.name), rebuild);
        } catch (e) {
            this.errors.textContent = String(e instanceof Error ? e.message : e);
        }
    }

    private markDirty(): void {
        const same = JSON.stringify(this.data) === JSON.stringify(this.saved[this.name]);
        if (same) this.dirty.delete(this.name);
        else this.dirty.add(this.name);
        this.persistUnsaved();
        this.fillPicker();
        this.refreshStatus();
    }

    private refreshStatus(): void {
        this.status.textContent = this.dirty.has(this.name) ? 'unsaved changes' : this.name in this.saved ? 'saved' : 'new, not saved';
        this.status.classList.toggle('pe-dirty', this.dirty.has(this.name));
    }

    private flash(text: string): void {
        this.status.textContent = text;
        window.setTimeout(() => this.refreshStatus(), 1500);
    }

    // ---- Files ----

    private async save(): Promise<void> {
        const errs = validateParticleEffect(this.data);
        if (errs.length) {
            this.flash('Fix the errors first');
            return;
        }
        const content = fileText(this.data);
        const res = await fetch(SAVE_ROUTE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: `src/config/particles/${this.name}.json`, content }),
        }).catch(() => null);
        if (!res?.ok) {
            this.flash(`Save failed${res ? `: ${await res.text()}` : ''}`);
            return;
        }
        this.saved[this.name] = structuredClone(this.data);
        this.markDirty();
        this.flash(`Saved src/config/particles/${this.name}.json`);
    }

    private duplicate(): void {
        const name = window.prompt('Name for the new effect (CapitalCase, letters and digits):', `${this.name}Copy`)?.trim();
        if (!name) return;
        if (!NAME_RE.test(name)) return this.flash('Name must be CapitalCase letters and digits');
        if (name in this.working) return this.flash(`${name} already exists`);
        this.working[name] = structuredClone(this.data);
        this.dirty.add(name);
        this.persistUnsaved();
        this.fillPicker();
        this.select(name);
    }

    private revert(): void {
        const saved = this.saved[this.name];
        if (!saved) {
            delete this.working[this.name];
            this.dirty.delete(this.name);
            this.persistUnsaved();
            this.fillPicker();
            this.select(Object.keys(this.working)[0]);
            return;
        }
        this.working[this.name] = structuredClone(saved);
        this.dirty.delete(this.name);
        this.persistUnsaved();
        this.fillPicker();
        this.select(this.name);
    }

    private download(): void {
        const blob = new Blob([fileText(this.data)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${this.name}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    private load(): void {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.json,application/json';
        input.addEventListener('change', async () => {
            const file = input.files?.[0];
            if (!file) return;
            let data: unknown;
            try {
                data = JSON.parse(await file.text());
            } catch {
                return this.flash(`${file.name} is not JSON`);
            }
            const errs = validateParticleEffect(data);
            if (errs.length) return this.flash(`${file.name}: ${errs[0]}`);
            const name = file.name.replace(/\.json$/i, '').replace(/[^A-Za-z0-9]/g, '');
            if (!NAME_RE.test(name)) return this.flash('File name must be CapitalCase, like SentryTrail.json');
            this.working[name] = data as ParticleEffectData;
            this.dirty.add(name);
            this.persistUnsaved();
            this.fillPicker();
            this.select(name);
            this.markDirty();
        });
        input.click();
    }

    private persistUnsaved(): void {
        if (this.opts.embedded) return;
        const unsaved = Object.fromEntries([...this.dirty].map(n => [n, this.working[n]]));
        try {
            if (this.dirty.size) localStorage.setItem(STORAGE_KEY, JSON.stringify(unsaved));
            else localStorage.removeItem(STORAGE_KEY);
        } catch { /* storage full or blocked: edits just don't survive a reload */ }
    }

    private restoreUnsaved(): void {
        let stored: Record<string, unknown> = {};
        try {
            stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        } catch { /* ignore a bad entry */ }
        for (const [name, data] of Object.entries(stored)) {
            if (validateParticleEffect(data).length || JSON.stringify(data) === JSON.stringify(this.saved[name])) continue;
            this.working[name] = data as ParticleEffectData;
            this.dirty.add(name);
        }
    }
}

/** What Save, Copy and Download write: fields in file order, laid out for hand editing. */
function fileText(data: ParticleEffectData): string {
    return formatJson(orderEffect(data));
}

/** A change outside the particle's look (emitter fields, texture, rotation on or off) needs a new `ParticleEffect`. */
function needsRebuild(a: ParticleEffectData, b: ParticleEffectData): boolean {
    const { particleOptions: ao, note: _an, ...ae } = a;
    const { particleOptions: bo, note: _bn, ...be } = b;
    const rotates = (o: ParticleOptionsData) => o.rotation !== undefined || o.spawnRotation !== undefined;
    return JSON.stringify(ae) !== JSON.stringify(be) || rotates(ao) !== rotates(bo);
}

/** Tooltips for each row, by its label (a box's own tooltip wins while the pointer is on the box). */
const ROW_HELP: Record<string, string> = {
    'texture': 'The particle image (a frame of the game\'s spritesheet). Soft ones glow; ring ones are hollow.',
    'blend': 'How particles mix with what is behind them: add brightens (glows, stacks to white); normal paints over.',
    'emit / s': 'How many particles are born per second while the effect plays.',
    'max particles': 'The most particles alive at once. Extra births are skipped, so raise it if a trail looks gappy.',
    'burst count': 'One-shot effects: this many particles are born at once when it plays, then it stops. Blank = keeps emitting.',
    'duration s': 'Stop emitting after this many seconds (alive particles still finish). Blank = never stops.',
    'angle °': 'Which way particles head when born: 0 right, 90 up, 180 left, 270 down.',
    'spread °': 'How wide the fan of headings is around the angle. 0 = a single line, 360 = every direction.',
    'spin °/s': 'Turns the emit angle over time, degrees per second (a rotating sprinkler).',
    'spin clockwise': 'Which way the emit angle spins.',
    'pool cap': 'In game: the most copies of this effect playing at once (bursts beyond it are skipped).',
    'life s': 'How long each particle lives, seconds. The boxes after it vary that per particle (min × and max ×).',
    'width px': 'Particle width at scale 1, in world pixels (16 px = 1 m). Min / max vary it per particle.',
    'height px': 'Particle height at scale 1, in world pixels. Min / max vary it per particle.',
    'turn toward': 'Tick to make particles turn from their birth heading toward this direction (x right, y down) over their life. 0, 0 makes them slow to a stop.',
    'spawn shape': 'Born on a disc (or a ring, with an inner radius) around the emitter instead of at its centre; the menu picks their starting heading.',
    'spawn rotation': 'Random starting rotation of each particle, degrees, between min and max.',
    'variance': 'Multiplies the whole curve per particle by a random amount between min and max (tick = min / max are values, not multipliers).',
    'variance (both axes)': 'Multiplies both scale curves per particle by one random amount between min and max, keeping the shape.',
    'start variance': 'Varies the start value per particle: multiplied by a random amount between min and max (tick = absolute values).',
    'end variance': 'Varies the end value per particle: multiplied by a random amount between min and max (tick = absolute values).',
};

function tip<T extends HTMLElement>(e: T, title: string): T {
    e.title = title;
    return e;
}

function row(label: string, ...controls: HTMLElement[]): HTMLElement {
    const r = el('div', 'pe-row');
    const l = el('span', 'pe-lbl', label);
    const help = ROW_HELP[label];
    if (help) {
        r.title = help;
        l.classList.add('pe-help');
    }
    r.append(l, ...controls);
    return r;
}

/** min / max multipliers (or absolute values) drawn per particle; blank = none. */
function varianceControl(value: VarianceData | undefined, onChange: (v: VarianceData | undefined) => void): HTMLElement {
    const wrap = el('span', 'pe-var');
    let min = value?.min, max = value?.max, abs = value?.absolute ?? false;
    const fire = () => onChange(varianceOf(min, max, abs));
    const a = numberInput(min, v => { min = v; fire(); }, { step: 0.05, placeholder: 'min', title: 'Smallest multiplier drawn per particle (blank: none)' });
    const b = numberInput(max, v => { max = v; fire(); }, { step: 0.05, placeholder: 'max', title: 'Largest multiplier drawn per particle' });
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = abs;
    c.title = 'Absolute: min / max are the values themselves, not multipliers of the base value';
    c.addEventListener('change', () => { abs = c.checked; fire(); });
    wrap.append(a, b, c);
    return wrap;
}

function channelVarianceControl(value: ChannelVarianceData | undefined, onChange: (v: ChannelVarianceData | undefined) => void): HTMLElement {
    const wrap = el('span', 'pe-chvar');
    const current: ChannelVarianceData = { ...value };
    for (const ch of ['r', 'g', 'b'] as const) {
        const lbl = el('span', 'pe-lbl', ch);
        lbl.title = `Varies the ${{ r: 'red', g: 'green', b: 'blue' }[ch]} channel per particle`;
        wrap.append(lbl, varianceControl(current[ch], v => {
            current[ch] = v;
            const out = Object.fromEntries(Object.entries(current).filter(([, x]) => x !== undefined));
            onChange(Object.keys(out).length ? out : undefined);
        }));
    }
    return wrap;
}
