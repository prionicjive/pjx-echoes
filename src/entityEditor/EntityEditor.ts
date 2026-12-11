// Entity editor (#191): pick an entity, edit its look file (sprite, tint, light, particle effect, body and collision
// shapes) with a live preview, then Save (npm run dev: writes src/config/entities/<type>.json) or Copy / Download.
// Plain DOM, like the game's overlays. The JSON pane is the file itself: edit it directly, or use the fields.
import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { ENTITY_BODY_RULES, presetFrom } from '../config/EntitiesConfig';
import { MAX_POLYGON_POINTS, formatLookJson, toLookFile, type EntityLookFile, type ShapeSpec, type Vec } from '../config/EntityLook';
import { lookFileName, parseLookFor } from '../config/EntityLooks';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import { EntityType } from '../entities/types';
import { PreviewScene, type ShapeHandle } from './PreviewScene';
import { traceSpriteHull } from './ShapeTrace';

const SAVE_ROUTE = '/__editor/save';
const LOOK_DIR = 'src/config/entities/';
/** Every look file: `<type>.json` (what the game plays) and named looks `<type>.<name>.json` (e.g. `sentry.default.json`). */
const LOOK_FILES = Object.fromEntries(
    Object.entries(import.meta.glob('../config/entities/*.json', { eager: true, import: 'default' }))
        .map(([path, data]) => [path.slice(path.lastIndexOf('/') + 1), data]),
) as Record<string, unknown>;
const LOOK_NAME = /^[a-z0-9-]+$/;
const SESSION_KEY = 'pjx-echoes:entity-editor:saved';

/** `sentry.shard.json` -> `shard`; the game file `sentry.json` -> ''. */
const lookNameOf = (type: EntityType, file: string): string =>
    file === lookFileName(type) ? '' : file.slice(type.length + 1, -'.json'.length);
const TYPES = Object.values(EntityType) as EntityType[];

/** Notes shown under an entity's name: where the game overrides its file. */
const NOTES: Partial<Record<EntityType, string>> = {
    Player: 'In play the active skin sets the ball, light and trail colours. The player always needs a light: it is their health.',
    Switch: 'In play the switch, its light and its effect take the exit pair\'s colour.',
    Gate: 'In play a gate takes its exit pair\'s colour.',
    Stalker: 'A dark hunter: no light by design. Its red halo is drawn separately (StalkerGlow).',
};

const LIGHT_FIELDS: Array<[key: string, label: string, step: number]> = [
    ['baseRadius', 'Radius (m)', 0.25], ['radiusVariance', 'Radius ±', 0.25],
    ['baseAlpha', 'Alpha', 0.05], ['alphaVariance', 'Alpha ±', 0.05], ['numRays', 'Rays', 30],
    ['flickerAlphaDuration', 'Flicker (s)', 0.1], ['flickerAlphaDurationVariance', 'Flicker ±', 0.1],
    ['oscillateColorDuration', 'Colour cycle (s)', 0.1], ['oscillateColorDurationVariance', 'Cycle ±', 0.1],
    ['oscillateColorDelay', 'Cycle delay (s)', 0.1], ['oscillateColorDelayVariance', 'Delay ±', 0.1],
];

const DEFAULT_LIGHT = (tint: string) => ({
    baseRadius: 4, radiusVariance: 1, baseAlpha: 0.5, alphaVariance: 0.4, numRays: 180, startColor: tint, endColor: tint,
    flickerAlphaDuration: 0.5, flickerAlphaDurationVariance: 2.5, oscillateColorDuration: 1.5,
    oscillateColorDurationVariance: 2, oscillateColorDelay: 0, oscillateColorDelayVariance: 2,
});

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') node.className = v;
        else node.setAttribute(k, v);
    }
    node.append(...children);
    return node;
}

export class EntityEditor {
    /** Working copies and their text on disk, by file name (`sentry.json`, `sentry.default.json`, ...). */
    private readonly files: Record<string, EntityLookFile> = {};
    private readonly savedText: Record<string, string> = {};
    private type: EntityType;
    /** The look file being edited. */
    private fileName: string;
    private scene!: PreviewScene;
    private frames: string[] = [];

    private list = el('nav', { class: 'ee-list' });
    private form = el('div', { class: 'ee-form' });
    private json = el('textarea', { class: 'ee-json', spellcheck: 'false' });
    private status = el('div', { class: 'ee-status' });
    private stage = el('div', { class: 'ee-stage' });

    constructor(private readonly root: HTMLElement) {
        // Files saved this session: Vite reloads the page after a save, sometimes before its file list catches up
        const savedThisSession = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '{}') as Record<string, string>;
        const sources: Record<string, unknown> = { ...LOOK_FILES };
        for (const [name, text] of Object.entries(savedThisSession)) if (!(name in sources)) sources[name] = JSON.parse(text);
        for (const [name, raw] of Object.entries(sources)) {
            const type = TYPES.find(t => name === lookFileName(t) || name.startsWith(`${t.toLowerCase()}.`));
            if (!type) continue;
            // Start from the file as it will be saved (defaults filled in), so the dirty check compares like with like;
            // a file that doesn't parse is kept as it is (the editor shows its error)
            let file: EntityLookFile;
            try { file = toLookFile(parseLookFor(type, raw)); } catch { file = raw as EntityLookFile; }
            this.files[name] = file;
            this.savedText[name] = formatLookJson(file);
        }
        const params = new URLSearchParams(location.search);
        const wanted = params.get('entity');
        this.type = TYPES.find(t => t.toLowerCase() === wanted?.toLowerCase()) ?? EntityType.Sentry;
        const look = params.get('look');
        const lookFile = look ? `${this.type.toLowerCase()}.${look}.json` : '';
        this.fileName = this.files[lookFile] ? lookFile : lookFileName(this.type);
    }

    async init(): Promise<void> {
        const sheet = await PIXI.Assets.load(Config.Spritesheet.path) as PIXI.Spritesheet;
        this.frames = Object.keys(sheet.textures).sort();

        const toolbar = this.buildToolbar();
        const side = el('section', { class: 'ee-side' }, this.form, this.buildJsonPane());
        this.root.append(this.list, el('main', { class: 'ee-main' }, toolbar, this.stage), side);

        this.scene = new PreviewScene(this.stage);
        await this.scene.init();
        this.scene.onHandleMoved = (h, to) => this.moveHandle(h, to);

        this.renderList();
        this.select(this.type, this.fileName);
        window.addEventListener('beforeunload', e => { if (TYPES.some(t => this.isDirty(t))) e.preventDefault(); });
    }

    // ---- state ------------------------------------------------------------------------------------

    private get file(): EntityLookFile {
        return this.files[this.fileName];
    }

    /** Look files of one entity: the game's first, then the named looks A-Z. */
    private looksOf(type: EntityType): string[] {
        const game = lookFileName(type);
        return [game, ...Object.keys(this.files).filter(n => n !== game && n.startsWith(`${type.toLowerCase()}.`)).sort()];
    }

    private fileDirty(name: string): boolean {
        return this.savedText[name] === undefined || formatLookJson(this.files[name]) !== this.savedText[name];
    }

    private isDirty(type: EntityType): boolean {
        return this.looksOf(type).some(n => this.fileDirty(n));
    }

    private select(type: EntityType, fileName = lookFileName(type)): void {
        this.type = type;
        this.fileName = fileName;
        if (this.scene) this.scene.refocus = true;
        const url = new URL(location.href);
        url.searchParams.set('entity', type.toLowerCase());
        const look = lookNameOf(type, fileName);
        if (look) url.searchParams.set('look', look);
        else url.searchParams.delete('look');
        history.replaceState(null, '', url);
        this.renderList();
        this.renderForm();
        this.changed({ rebuildForm: false });
    }

    /**
     * After any edit: validate, rebuild the preview, refresh the JSON pane and the dirty marks. An invalid file keeps
     * the last good preview and shows the error.
     */
    private changed(opts: { rebuildForm?: boolean; fromJson?: boolean } = {}): void {
        if (opts.rebuildForm) this.renderForm();
        if (!opts.fromJson && document.activeElement !== this.json) this.json.value = formatLookJson(this.file);
        try {
            const look = parseLookFor(this.type, this.file);
            this.scene.setEntity(presetFrom(this.type, look, ENTITY_BODY_RULES[this.type]));
            const dirty = this.fileDirty(this.fileName);
            this.setStatus(dirty ? 'Unsaved changes' : 'Saved', dirty ? 'dirty' : 'ok');
        } catch (e) {
            this.setStatus(String((e as Error).message), 'error');
        }
        this.renderList();
    }

    private setStatus(text: string, kind: 'ok' | 'dirty' | 'error'): void {
        this.status.textContent = text;
        this.status.dataset.kind = kind;
    }

    // ---- layout -----------------------------------------------------------------------------------

    private renderList(): void {
        this.list.replaceChildren(
            el('h1', {}, 'Entities'),
            ...TYPES.map(type => {
                const b = el('button', { class: `ee-entity${type === this.type ? ' is-on' : ''}` }, type);
                if (this.isDirty(type)) b.append(el('span', { class: 'ee-dot', title: 'Unsaved changes' }));
                b.onclick = () => this.select(type, type === this.type ? this.fileName : lookFileName(type));
                return b;
            }),
            el('p', { class: 'ee-hint' }, 'Files: src/config/entities/'),
        );
    }

    private buildToolbar(): HTMLElement {
        const bar = el('div', { class: 'ee-toolbar' });
        const toggle = (label: string, key: 'showShapes' | 'postFx' | 'showLight' | 'showParticles', after: () => void) => {
            const input = el('input', { type: 'checkbox' });
            input.checked = this.sceneOption(key);
            input.onchange = () => { this.scene.options[key] = input.checked; after(); };
            return el('label', { class: 'ee-check' }, input, label);
        };
        const mode = el('button', { class: 'ee-btn' }, 'Edit shapes');
        mode.onclick = () => {
            this.scene.options.simulate = !this.scene.options.simulate;
            mode.textContent = this.scene.options.simulate ? 'Edit shapes' : 'Back to physics';
            mode.classList.toggle('is-on', !this.scene.options.simulate);
            if (this.scene.options.simulate) this.scene.fit();
            else this.scene.refocus = true;
            this.changed();
        };
        const kick = el('button', { class: 'ee-btn' }, 'Kick');
        kick.onclick = () => this.scene.kick();
        const probe = el('button', { class: 'ee-btn' }, 'Throw ball');
        probe.onclick = () => this.scene.fireProbe();
        const rebuild = () => this.changed();
        bar.append(mode, kick, probe,
            toggle('Shapes', 'showShapes', () => {}),
            toggle('Light', 'showLight', rebuild),
            toggle('Particles', 'showParticles', rebuild),
            toggle('Bloom + CRT', 'postFx', () => this.scene.applyPostFx()),
            el('span', { class: 'ee-hint' }, 'Drag the entity or the blue ball to fling it; wheel zooms. Outlines turn white on contact. Edit shapes: drag the handles.'));
        return bar;
    }

    private sceneOption(key: 'showShapes' | 'postFx' | 'showLight' | 'showParticles'): boolean {
        return this.scene?.options[key] ?? true;
    }

    private buildJsonPane(): HTMLElement {
        this.json.onchange = () => this.applyJson();
        this.json.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.applyJson(); } };
        const save = el('button', { class: 'ee-btn ee-primary' }, 'Save');
        save.onclick = () => void this.save();
        if (!import.meta.env.DEV) {
            save.disabled = true;
            save.title = 'Saving writes the repo file, so it works under npm run dev only. Use Copy or Download here.';
        }
        const copy = el('button', { class: 'ee-btn' }, 'Copy JSON');
        copy.onclick = () => void navigator.clipboard.writeText(formatLookJson(this.file)).then(() => this.setStatus('Copied', 'ok'));
        const download = el('button', { class: 'ee-btn' }, 'Download');
        download.onclick = () => {
            const a = el('a', { href: URL.createObjectURL(new Blob([formatLookJson(this.file)], { type: 'application/json' })), download: this.fileName });
            a.click();
            URL.revokeObjectURL(a.href);
        };
        const revert = el('button', { class: 'ee-btn' }, 'Revert');
        revert.onclick = () => {
            const saved = this.savedText[this.fileName];
            if (saved === undefined) return;
            this.files[this.fileName] = JSON.parse(saved);
            this.changed({ rebuildForm: true });
        };
        return el('div', { class: 'ee-jsonpane' },
            el('h2', {}, 'File ', el('code', { class: 'ee-path' })),
            this.json,
            el('div', { class: 'ee-actions' }, save, copy, download, revert),
            this.status);
    }

    private applyJson(): void {
        try {
            this.files[this.fileName] = JSON.parse(this.json.value);
        } catch (e) {
            this.setStatus(`JSON: ${(e as Error).message}`, 'error');
            return;
        }
        this.changed({ rebuildForm: true, fromJson: true });
    }

    private async save(): Promise<void> {
        const type = this.type, name = this.fileName;
        try {
            parseLookFor(type, this.files[name]);
        } catch (e) {
            this.setStatus(`Not saved: ${(e as Error).message}`, 'error');
            return;
        }
        const content = formatLookJson(this.files[name]);
        const path = `${LOOK_DIR}${name}`;
        // Noted before the write: the dev server may reload the page as soon as the file lands
        const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? '{}') as Record<string, string>;
        sessionStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, [name]: content }));
        const res = await fetch(SAVE_ROUTE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, content }) });
        if (!res.ok) {
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
            this.setStatus(`Not saved: ${await res.text()}`, 'error');
            return;
        }
        this.savedText[name] = content;
        this.setStatus(`Saved ${path}`, 'ok');
        this.renderList();
    }

    // ---- form -------------------------------------------------------------------------------------

    private renderForm(): void {
        const f = this.file;
        const rules = ENTITY_BODY_RULES[this.type];
        (this.root.querySelector('.ee-path') as HTMLElement | null)?.replaceChildren(`${LOOK_DIR}${this.fileName}`);
        const note = NOTES[this.type];
        this.form.replaceChildren(
            el('h2', {}, this.type),
            ...(note ? [el('p', { class: 'ee-note' }, note)] : []),
            this.looksSection(),
            this.spriteSection(f),
            this.lightSection(f),
            this.particleSection(f),
            this.bodySection(f, `${rules.type}${rules.isSensor ? ', sensor (touches without bouncing)' : ''}`),
        );
    }

    /**
     * The entity's looks: the one the game plays (`<type>.json`) and named ones beside it (`<type>.<name>.json`,
     * `default` = the look before any editing). Save as new look copies the current fields into a new name; Use in
     * game copies a named look into `<type>.json` (then Save to keep it).
     */
    private looksSection(): HTMLElement {
        const type = this.type, game = lookFileName(type);
        const select = el('select');
        for (const name of this.looksOf(type)) {
            const label = name === game ? `In game (${name})` : lookNameOf(type, name);
            select.append(el('option', { value: name }, `${label}${this.fileDirty(name) ? ' •' : ''}`));
        }
        select.value = this.fileName;
        select.onchange = () => this.select(type, select.value);

        const nameInput = el('input', { type: 'text', placeholder: 'new look name', class: 'ee-name' });
        const saveAs = el('button', { class: 'ee-btn ee-small' }, 'Save as new look');
        saveAs.onclick = () => {
            const name = nameInput.value.trim().toLowerCase();
            const file = `${type.toLowerCase()}.${name}.json`;
            if (!LOOK_NAME.test(name)) return this.setStatus('Look names use a-z, 0-9 and -', 'error');
            if (this.files[file]) return this.setStatus(`${file} already exists: pick it in the list`, 'error');
            this.files[file] = JSON.parse(formatLookJson(this.file));
            this.select(type, file);
            if (import.meta.env.DEV) void this.save();
        };
        const body: Node[] = [el('label', { class: 'ee-field ee-wide' }, el('span', {}, 'Look'), select)];
        if (this.fileName !== game) {
            const use = el('button', { class: 'ee-btn ee-small' }, 'Use in game');
            use.title = `Copies this look into ${game}, the file the game plays (Save to keep it)`;
            use.onclick = () => {
                this.files[game] = JSON.parse(formatLookJson(this.file));
                this.select(type, game);
            };
            body.push(el('div', { class: 'ee-actions' }, use));
        }
        body.push(el('div', { class: 'ee-actions' }, nameInput, saveAs));
        return this.section('Looks', ...body);
    }

    private num(label: string, get: () => number | undefined, set: (v: number) => void, step = 0.05): HTMLElement {
        const input = el('input', { type: 'number', step: String(step) });
        input.value = String(get() ?? '');
        input.oninput = () => {
            const v = input.valueAsNumber;
            if (Number.isFinite(v)) { set(v); this.changed(); }
        };
        return el('label', { class: 'ee-field' }, el('span', {}, label), input);
    }

    private color(label: string, get: () => string, set: (v: string) => void): HTMLElement {
        const input = el('input', { type: 'color' });
        input.value = get();
        input.oninput = () => { set(input.value); this.changed(); };
        return el('label', { class: 'ee-field' }, el('span', {}, label), input);
    }

    private section(title: string, ...body: Node[]): HTMLElement {
        return el('fieldset', { class: 'ee-section' }, el('legend', {}, title), ...body);
    }

    private spriteSection(f: EntityLookFile): HTMLElement {
        const select = el('select');
        for (const frame of this.frames) select.append(el('option', { value: frame }, frame));
        if (!this.frames.includes(f.sprite.texture)) select.append(el('option', { value: f.sprite.texture }, `${f.sprite.texture} (missing)`));
        select.value = f.sprite.texture;
        select.onchange = () => { f.sprite.texture = select.value; this.changed(); };
        return this.section('Sprite',
            el('label', { class: 'ee-field' }, el('span', {}, 'Texture'), select),
            this.num('Width (m)', () => f.sprite.width, v => { f.sprite.width = v; }),
            this.num('Height (m)', () => f.sprite.height, v => { f.sprite.height = v; }),
            this.color('Tint', () => f.sprite.tint, v => { f.sprite.tint = v; }),
        );
    }

    private lightSection(f: EntityLookFile): HTMLElement {
        const on = el('input', { type: 'checkbox' });
        on.checked = f.light !== null;
        on.onchange = () => { f.light = on.checked ? DEFAULT_LIGHT(f.sprite.tint) : null; this.changed({ rebuildForm: true }); };
        const body: Node[] = [el('label', { class: 'ee-check' }, on, 'Has a light')];
        const light = f.light as Record<string, number | string> | null;
        if (light) {
            body.push(
                this.color('Colour from', () => String(light.startColor), v => { light.startColor = v; }),
                this.color('Colour to', () => String(light.endColor), v => { light.endColor = v; }),
                ...LIGHT_FIELDS.map(([key, label, step]) => this.num(label, () => Number(light[key]), v => { light[key] = v; }, step)),
            );
        }
        return this.section('Light', ...body);
    }

    private particleSection(f: EntityLookFile): HTMLElement {
        const select = el('select');
        select.append(el('option', { value: '' }, '(none)'));
        for (const name of Object.keys(ParticleEffectsConfig).sort()) select.append(el('option', { value: name }, name));
        select.value = f.particleEffect ?? '';
        select.onchange = () => { f.particleEffect = select.value || null; this.changed({ rebuildForm: true }); };
        const body: Node[] = [el('label', { class: 'ee-field' }, el('span', {}, 'Effect'), select)];
        if (f.particleEffect) {
            body.push(el('a', { class: 'ee-link', href: `/particles.html?effect=${encodeURIComponent(f.particleEffect)}`, target: '_blank' },
                `Edit ${f.particleEffect} in the particle editor ↗`));
        }
        return this.section('Particle effect', ...body);
    }

    private bodySection(f: EntityLookFile, kind: string): HTMLElement {
        const b = (f.body ??= {});
        const fixed = el('input', { type: 'checkbox' });
        fixed.checked = b.fixedRotation ?? false;
        fixed.onchange = () => { b.fixedRotation = fixed.checked; this.changed(); };
        const shapes = b.shapes ?? [];
        const add = (label: string, make: () => ShapeSpec | null) => {
            const btn = el('button', { class: 'ee-btn ee-small' }, label);
            btn.onclick = () => {
                const shape = make();
                if (!shape) return;
                b.shapes = [...(b.shapes ?? []), shape];
                this.changed({ rebuildForm: true });
            };
            return btn;
        };
        const s = f.sprite;
        const reset = el('button', { class: 'ee-btn ee-small' }, 'Use sprite size');
        reset.title = 'No shapes listed: the body is a circle (round entities) or a box the sprite\'s size';
        reset.onclick = () => { delete b.shapes; this.changed({ rebuildForm: true }); };
        return this.section('Body and collision',
            el('p', { class: 'ee-note' }, `Body: ${kind} (set in code). Shapes are meters from the entity's center, +y down.`),
            this.num('Density', () => b.density ?? 1, v => { b.density = v; }),
            this.num('Friction', () => b.friction ?? 0, v => { b.friction = v; }),
            this.num('Bounce', () => b.restitution ?? 0, v => { b.restitution = v; }),
            this.num('Damping', () => b.linearDamping ?? 0, v => { b.linearDamping = v; }),
            el('label', { class: 'ee-check' }, fixed, 'Fixed rotation'),
            ...shapes.map((shape, i) => this.shapeRow(b, shape, i)),
            shapes.length ? el('span') : el('p', { class: 'ee-note' }, 'No shapes listed: the body follows the sprite size.'),
            el('div', { class: 'ee-actions' },
                add('+ Circle', () => ({ shape: 'circle', radius: Math.min(s.width, s.height) / 2 })),
                add('+ Box', () => ({ shape: 'box', width: s.width, height: s.height })),
                add('+ Polygon', () => ({ shape: 'polygon', points: [[0, -s.height / 2], [s.width / 2, s.height / 2], [-s.width / 2, s.height / 2]] })),
                add('Trace sprite', () => this.traceSprite()),
                reset),
        );
    }

    private shapeRow(b: NonNullable<EntityLookFile['body']>, shape: ShapeSpec, i: number): HTMLElement {
        const remove = el('button', { class: 'ee-btn ee-small', title: 'Remove this shape' }, '✕');
        remove.onclick = () => { b.shapes = b.shapes!.filter((_, j) => j !== i); this.changed({ rebuildForm: true }); };
        const fields: Node[] = [];
        const s = shape as Record<string, unknown>;
        const n = (key: string, label: string, step = 0.05) => this.num(label, () => s[key] as number | undefined, v => { s[key] = v; }, step);
        if (shape.shape === 'circle') fields.push(n('radius', 'Radius'), n('x', 'X'), n('y', 'Y'));
        if (shape.shape === 'box') fields.push(n('width', 'Width'), n('height', 'Height'), n('x', 'X'), n('y', 'Y'), n('angle', 'Angle°', 5));
        if (shape.shape === 'polygon') {
            const text = el('textarea', { class: 'ee-points', rows: String(Math.min(shape.points.length, MAX_POLYGON_POINTS)), spellcheck: 'false' });
            text.value = shape.points.map(([x, y]) => `${x}, ${y}`).join('\n');
            text.onchange = () => {
                const points = text.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => l.split(/[ ,]+/).map(Number) as Vec);
                if (points.some(p => p.length !== 2 || p.some(v => !Number.isFinite(v)))) {
                    this.setStatus('Points: one "x, y" per line', 'error');
                    return;
                }
                shape.points = points;
                this.changed();
            };
            fields.push(el('label', { class: 'ee-field ee-wide' }, el('span', {}, `Points (x, y per line, convex, 3 to ${MAX_POLYGON_POINTS})`), text));
        }
        return el('div', { class: 'ee-shape' }, el('div', { class: 'ee-shape-head' }, el('strong', {}, `${i + 1}. ${shape.shape}`), remove), ...fields);
    }

    /** Polygon handles move points; a circle or box handle moves the shape. Live, from the canvas. */
    private moveHandle(h: ShapeHandle, to: Vec): void {
        const shape = this.file.body?.shapes?.[h.shape];
        if (!shape) return;
        if (shape.shape === 'polygon' && h.point >= 0) shape.points[h.point] = to;
        else if (shape.shape !== 'polygon') { shape.x = to[0]; shape.y = to[1]; }
        this.changed({ rebuildForm: true });
    }

    /** A convex polygon around the sprite frame's visible pixels (at most MAX_POLYGON_POINTS points). */
    private traceSprite(): ShapeSpec | null {
        const f = this.file;
        const texture = PIXI.Texture.from(f.sprite.texture);
        const { pixels, width, height } = this.scene.app.renderer.extract.pixels(texture);
        const alpha = new Uint8Array(width * height);
        for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
        const points = traceSpriteHull(alpha, width, height, f.sprite, MAX_POLYGON_POINTS);
        if (points.length < 3) {
            this.setStatus('Trace: the frame has no visible pixels', 'error');
            return null;
        }
        return { shape: 'polygon', points };
    }
}
