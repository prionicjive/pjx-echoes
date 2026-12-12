// Sound audition (#211): /audio.html. One row per game sound, every candidate playable, with the music underneath at
// game volume, a mix check that plays a run of game events with the picks, and picks that copy out as text.
// A dev tool: separate Vite entry, never in the game bundle or its offline cache.
import { AudioConfig, type SfxName } from '../config/AudioConfig';
import { sentryPickupRate } from '../audio/PickupPitch';
import { GESTURES } from '../audio/SfxGestures';
import { keyLabel, parseKey, scaleLabel, TONICS, type Mode, type MusicKey, type Tonic } from '../audio/MusicKey';
import { formatPicks, parsePicks, type Picks } from './Picks';
import { renderVariant } from './Synth';
import { FAMILIES, variantsFor, type VariantId, type VariantInfo } from './Variants';
import { encodeWav } from './Wav';

const STORAGE_KEY = 'pjx-echoes:audition:v1';
const KEY_STORAGE = 'pjx-echoes:audition-key:v1';
/**
 * Music beds to play under the sounds: the game's track (a recording in F minor: it does not follow the key picker).
 * A replacement track is planned; add it here with its key.
 */
const MUSIC_BEDS: readonly { label: string; src: string; key: MusicKey }[] = [
    { label: 'Game track (F minor)', src: '/audio/music/main.mp3', key: { tonic: 'F', mode: 'minor' } },
];
const sameKey = (a: MusicKey, b: MusicKey) => a.tonic === b.tonic && a.mode === b.mode;
const NAMES = Object.keys(GESTURES) as SfxName[];

/** A run of game events for the mix check: seconds, sound, playback rate. */
type Cue = [number, SfxName, number?];

const climb = (n: number, of: number) => sentryPickupRate(n, of, AudioConfig.sentryPitch);

const GOOD_RUN: Cue[] = [
    [0, 'lidar'], [1.1, 'bump'], [1.8, 'sentry', climb(1, 4)], [2.6, 'torch'], [3.3, 'lidar'],
    [4.2, 'sentry', climb(2, 4)], [5.0, 'stalkerHit'], [5.6, 'lidar'], [6.0, 'stalkerHit'], [6.5, 'stalkerDeath'],
    [8.0, 'sentry', climb(3, 4)], [9.0, 'sentry', climb(4, 4)], [9.35, 'mapReveal'], [11.2, 'switch'], [12.6, 'exit'],
];
const BAD_RUN: Cue[] = [
    [0, 'lidar'], [0.9, 'bump'], [1.6, 'sting'], [2.4, 'bump'], [3.0, 'lidar'], [3.8, 'sting'], [4.6, 'sting'], [4.75, 'lightOut'],
];

const labelOf = (id: VariantId): string =>
    id === 'current' ? 'Current' : id === 'retuned' ? 'Current, in key' : FAMILIES.find(f => f.id === id)!.label;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

export class AuditionPage {
    private ctx: AudioContext | null = null;
    private sfxBus: GainNode | null = null;
    private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
    private readonly music = new Audio(MUSIC_BEDS[0].src);
    private bed = 0;
    private picks: Picks;
    private readonly cards = new Map<SfxName, Map<VariantId, HTMLElement>>();
    private readonly status: HTMLElement;
    private playing: AudioBufferSourceNode[] = [];
    private key: MusicKey;
    private readonly rows: HTMLElement;
    private readonly keyNote: HTMLElement;
    private renderToken = 0;

    constructor(private readonly root: HTMLElement) {
        this.picks = parsePicks(localStorage.getItem(STORAGE_KEY), NAMES);
        this.music.loop = true;
        this.music.volume = AudioConfig.music.main.volume;
        this.status = el('span', 'au-status');
        this.rows = el('div', 'au-rows');
        this.keyNote = el('p', 'au-keynote');
        let saved: unknown = null;
        try {
            saved = JSON.parse(localStorage.getItem(KEY_STORAGE) ?? 'null');
        } catch {
            // ignore a bad save
        }
        this.key = parseKey(saved) ?? AudioConfig.key;
    }

    mount(): void {
        this.root.append(this.header(), this.rows);
        this.buildRows();
    }

    /** (Re)builds every row for the current key and renders its candidates. */
    private buildRows(): void {
        this.cards.clear();
        this.rows.replaceChildren(...NAMES.map(n => this.row(n)));
        this.refreshPicks();
        this.refreshKeyNote();
        void this.renderAll();
    }

    private setKey(key: MusicKey): void {
        if (sameKey(key, this.key)) return;
        this.stopAll();
        this.key = key;
        localStorage.setItem(KEY_STORAGE, JSON.stringify(key));
        this.buildRows();
    }

    private refreshKeyNote(): void {
        const game = sameKey(this.key, AudioConfig.key) ? ' (the game key, AudioConfig.key)' : ` (the game key is ${keyLabel(AudioConfig.key)})`;
        let text = `Key: ${keyLabel(this.key)}${game}. Rewards use ${scaleLabel(this.key)}; harm sounds add one clashing note on purpose.`;
        const bedKey = MUSIC_BEDS[this.bed].key;
        if (!sameKey(this.key, bedKey)) text += ` The music bed you chose is in ${keyLabel(bedKey)}, so the new sounds clash with it.`;
        this.keyNote.textContent = text;
    }

    // ---- audio ----------------------------------------------------------------------------

    private audio(): { ctx: AudioContext; bus: GainNode } {
        if (!this.ctx) {
            this.ctx = new AudioContext();
            this.sfxBus = this.ctx.createGain();
            this.sfxBus.connect(this.ctx.destination);
        }
        if (this.ctx.state !== 'running') void this.ctx.resume();
        return { ctx: this.ctx, bus: this.sfxBus! };
    }

    private buffer(name: SfxName, v: VariantInfo): Promise<AudioBuffer | null> {
        const key = `${this.key.tonic}-${this.key.mode}:${name}:${v.id}`;
        let p = this.buffers.get(key);
        if (!p) {
            p = renderVariant(name, v, this.key).catch(err => {
                console.warn(`[audition] ${key} failed`, err);
                return null;
            });
            this.buffers.set(key, p);
        }
        return p;
    }

    /** Plays a candidate at the game's volume for that sound, `delay` seconds from now. */
    private async play(name: SfxName, v: VariantInfo, delay = 0, rate = 1): Promise<void> {
        const { ctx, bus } = this.audio();
        const buf = await this.buffer(name, v);
        if (!buf) return;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        const g = ctx.createGain();
        g.gain.value = AudioConfig.sfx[name].volume;
        src.connect(g).connect(bus);
        src.start(ctx.currentTime + delay);
        this.playing.push(src);
        src.onended = () => (this.playing = this.playing.filter(s => s !== src));
    }

    private stopAll(): void {
        for (const s of this.playing) {
            try {
                s.stop();
            } catch {
                // already stopped
            }
        }
        this.playing = [];
    }

    /** The picked candidate, or the first one that has a sound (Current if a file ships, else Sonar). */
    private chosen(name: SfxName): VariantInfo {
        const vs = variantsFor(name, this.key);
        return vs.find(v => v.id === this.picks.pick[name]) ?? vs[0];
    }

    private async playRun(cues: Cue[]): Promise<void> {
        this.stopAll();
        await Promise.all(cues.map(([, name]) => this.buffer(name, this.chosen(name))));
        for (const [at, name, rate] of cues) void this.play(name, this.chosen(name), at + 0.05, rate ?? 1);
    }

    private async renderAll(): Promise<void> {
        const token = ++this.renderToken;
        let done = 0;
        const total = NAMES.reduce((n, name) => n + variantsFor(name, this.key).length, 0);
        for (const name of NAMES) {
            for (const v of variantsFor(name, this.key)) {
                const buf = await this.buffer(name, v);
                if (token !== this.renderToken) return; // the key changed: a newer pass draws
                const card = this.cards.get(name)?.get(v.id);
                if (card) drawWave(card.querySelector('canvas')!, buf);
                this.status.textContent = `Rendering ${++done} / ${total}`;
            }
        }
        this.status.textContent = '';
    }

    // ---- picks ----------------------------------------------------------------------------

    private setPick(name: SfxName, id: VariantId): void {
        this.picks.pick[name] = id;
        this.save();
    }

    private save(): void {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.picks));
        this.refreshPicks();
    }

    private refreshPicks(): void {
        for (const [name, cards] of this.cards) {
            for (const [id, card] of cards) card.classList.toggle('is-picked', this.picks.pick[name] === id);
        }
    }

    // ---- DOM ------------------------------------------------------------------------------

    private header(): HTMLElement {
        const head = el('header', 'au-head');
        head.append(el('h1', undefined, 'Echoes sound audition'));
        head.append(
            el(
                'p',
                'au-lede',
                'Click a card to hear it; click its dot to pick it. Every candidate plays at one level, scaled by the game volume for that sound. ' +
                    'Every new sound is written in scale tones, so the key picker moves the whole set. Pick one family for everything for a matched set, or mix.',
            ),
        );

        head.append(this.keyNote);

        const bar = el('div', 'au-bar');
        const tonic = el('select', 'au-select');
        tonic.title = 'Key';
        for (const t of TONICS) tonic.append(new Option(t.replace('b', '♭').replace('#', '♯'), t));
        const mode = el('select', 'au-select');
        for (const m of ['minor', 'major']) mode.append(new Option(m, m));
        const syncKey = () => {
            tonic.value = this.key.tonic;
            mode.value = this.key.mode;
        };
        syncKey();
        const onKey = () => this.setKey({ tonic: tonic.value as Tonic, mode: mode.value as Mode });
        tonic.onchange = onKey;
        mode.onchange = onKey;
        const gameKey = el('button', 'au-btn', 'Game key');
        gameKey.title = `Back to AudioConfig.key (${keyLabel(AudioConfig.key)})`;
        gameKey.onclick = () => {
            this.setKey(AudioConfig.key);
            syncKey();
        };
        bar.append(el('span', 'au-sep au-first', 'Key:'), tonic, mode, gameKey);

        const musicBtn = el('button', 'au-btn', 'Music bed: off');
        musicBtn.onclick = () => {
            this.audio();
            if (this.music.paused) void this.music.play();
            else this.music.pause();
            musicBtn.textContent = `Music bed: ${this.music.paused ? 'off' : 'on'}`;
            musicBtn.classList.toggle('is-on', !this.music.paused);
        };
        const bedSel = el('select', 'au-select');
        bedSel.title = 'Which music plays under the sounds';
        MUSIC_BEDS.forEach((b, i) => bedSel.append(new Option(b.label, String(i))));
        // Default to the bed in the page's key, if there is one
        this.bed = Math.max(0, MUSIC_BEDS.findIndex(b => sameKey(b.key, this.key)));
        bedSel.value = String(this.bed);
        this.music.src = MUSIC_BEDS[this.bed].src;
        bedSel.onchange = () => {
            const wasPlaying = !this.music.paused;
            const at = this.music.currentTime;
            this.bed = Number(bedSel.value);
            this.music.src = MUSIC_BEDS[this.bed].src;
            this.music.currentTime = at;
            if (wasPlaying) void this.music.play();
            this.refreshKeyNote();
        };
        bar.append(musicBtn);
        if (MUSIC_BEDS.length > 1) bar.append(bedSel);

        bar.append(el('span', 'au-sep', 'Pick for all:'));
        for (const id of ['current', ...FAMILIES.map(f => f.id)] as VariantId[]) {
            const b = el('button', 'au-btn', labelOf(id));
            b.onclick = () => {
                for (const name of NAMES) {
                    // Current falls back to Sonar where nothing ships yet
                    const has = variantsFor(name, this.key).some(v => v.id === id);
                    this.picks.pick[name] = has ? id : 'sonar';
                }
                this.save();
            };
            bar.append(b);
        }

        bar.append(el('span', 'au-sep', 'Mix check:'));
        const good = el('button', 'au-btn', '▶ Good run');
        good.title = 'LIDAR, a bump, Sentries climbing, a torch, a Stalker killed, the map reveal, the switch, the exit';
        good.onclick = () => void this.playRun(GOOD_RUN);
        const bad = el('button', 'au-btn', '▶ Bad run');
        bad.title = 'Bumps and three Stalker stings until the light goes out';
        bad.onclick = () => void this.playRun(BAD_RUN);
        const stop = el('button', 'au-btn', '■ Stop');
        stop.onclick = () => this.stopAll();
        bar.append(good, bad, stop);

        const copy = el('button', 'au-btn au-primary', 'Copy picks');
        copy.onclick = async () => {
            const text = formatPicks(this.picks, NAMES, labelOf, keyLabel(this.key));
            try {
                await navigator.clipboard.writeText(text);
                copy.textContent = 'Copied';
            } catch {
                window.prompt('Copy your picks:', text);
            }
            setTimeout(() => (copy.textContent = 'Copy picks'), 1500);
        };
        bar.append(copy, this.status);
        head.append(bar);
        return head;
    }

    private row(name: SfxName): HTMLElement {
        const g = GESTURES[name];
        const row = el('section', `au-row au-${g.mood}`);
        const info = el('div', 'au-info');
        info.append(el('h2', undefined, name), el('div', 'au-event', g.event), el('div', 'au-mood', g.mood));
        if (name === 'sentry') {
            const b = el('button', 'au-btn au-small', '▶ Climb (5 pickups)');
            b.title = 'The picked Sentry sound at the rates the game uses for a cave with 5 Sentries';
            b.onclick = () => {
                this.stopAll();
                for (let i = 1; i <= 5; i++) void this.play(name, this.chosen(name), (i - 1) * 0.45, climb(i, 5));
            };
            info.append(b);
        }
        const note = el('input', 'au-note');
        note.placeholder = 'Note (optional)';
        note.value = this.picks.note[name] ?? '';
        note.oninput = () => {
            this.picks.note[name] = note.value;
            this.save();
        };
        info.append(note);

        const cards = el('div', 'au-cards');
        const byId = new Map<VariantId, HTMLElement>();
        for (const v of variantsFor(name, this.key)) {
            const card = el('div', `au-card au-v-${v.id}`);
            card.tabIndex = 0;
            const top = el('div', 'au-card-top');
            const pick = el('button', 'au-pick');
            pick.title = 'Pick this one';
            pick.onclick = e => {
                e.stopPropagation();
                this.setPick(name, v.id);
            };
            const dl = el('button', 'au-dl', '⬇');
            dl.title = 'Download WAV';
            dl.onclick = async e => {
                e.stopPropagation();
                const buf = await this.buffer(name, v);
                if (buf) download(buf, `${name}.${v.id}.${this.key.tonic}-${this.key.mode}.wav`);
            };
            top.append(pick, el('strong', undefined, v.label), dl);
            card.append(top, el('canvas'), el('div', 'au-detail', v.detail));
            const go = () => {
                this.stopAll();
                void this.play(name, v);
            };
            card.onclick = go;
            card.onkeydown = e => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    go();
                }
            };
            byId.set(v.id, card);
            cards.append(card);
        }
        this.cards.set(name, byId);
        row.append(info, cards);
        return row;
    }
}

function drawWave(canvas: HTMLCanvasElement, buf: AudioBuffer | null): void {
    const w = (canvas.width = 220);
    const h = (canvas.height = 44);
    const g = canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, w, h);
    if (!buf) {
        g.fillStyle = '#555a70';
        g.font = '11px system-ui';
        g.fillText('no file', 8, h / 2 + 4);
        return;
    }
    const d = buf.getChannelData(0);
    const step = Math.max(1, Math.floor(d.length / w));
    g.fillStyle = '#5fd4ff';
    for (let x = 0; x < w; x++) {
        let peak = 0;
        for (let i = x * step; i < Math.min(d.length, (x + 1) * step); i++) peak = Math.max(peak, Math.abs(d[i]));
        const y = peak * (h / 2 - 1);
        g.fillRect(x, h / 2 - y, 1, Math.max(1, 2 * y));
    }
}

function download(buf: AudioBuffer, file: string): void {
    const channels = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    const url = URL.createObjectURL(new Blob([encodeWav(channels, buf.sampleRate)], { type: 'audio/wav' }));
    const a = el('a');
    a.href = url;
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
