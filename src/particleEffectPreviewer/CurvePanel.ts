// CurvePanel.ts: the previewer's side panel (#188). Pick an effect, see each property over a particle's life,
// and edit its curves as JSON; Apply rebuilds the effect with them. Dev tool only (public/particles.html).

import { ParticleEffectOptions, ParticleOptions } from '../particles/ParticleEffect';
import { BezierEase, ColorCurve, ColorKey, Curve, CurveKey, resolveColorCurve, resolveCurve } from '../particles/Curve';

/** The curve properties of `ParticleOptions` and, for those with one, the start / end pair they replace. */
const TRACKS = [
    { key: 'alpha', start: 'startAlpha', end: 'endAlpha', fallback: 1 },
    { key: 'scaleX', start: 'startScaleX', end: 'endScaleX', fallback: 1 },
    { key: 'scaleY', start: 'startScaleY', end: 'endScaleY', fallback: 1 },
    { key: 'speed', start: 'startSpeed', end: 'endSpeed', fallback: 0 },
    { key: 'rotation', start: null, end: null, fallback: 0 },
] as const;

type TrackKey = (typeof TRACKS)[number]['key'];
type CurveOverrides = Partial<Record<TrackKey, Curve>> & { tint?: ColorCurve };

interface KeyJson { t: number; v: number; ease?: number[] | string }
interface ColorKeyJson { t: number; color: string; ease?: number[] | string }

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/** The template's tracks as editable keys: a curve's own keys, or its start / end pair as two keys. */
function toJson(o: ParticleOptions): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const tr of TRACKS) {
        const c = resolveCurve(o[tr.key]);
        if (c) out[tr.key] = c.keys.map(k => ({ t: k.t, v: k.v, ...(k.ease ? { ease: k.ease } : {}) }));
        else if (tr.start) {
            const a = o[tr.start] ?? tr.fallback;
            out[tr.key] = [{ t: 0, v: a }, { t: 1, v: o[tr.end!] ?? a }];
        }
    }
    const tint = resolveColorCurve(o.tint);
    if (tint) out.tint = tint.keys.map(k => ({ t: k.t, color: typeof k.color === 'number' ? hex(k.color) : k.color, ...(k.ease ? { ease: k.ease } : {}) }));
    else {
        const a = o.startTint?.toNumber() ?? 0xffffff;
        out.tint = [{ t: 0, color: hex(a) }, { t: 1, color: hex(o.endTint?.toNumber() ?? a) }];
    }
    return out;
}

function easeOf(e: number[] | string | undefined): BezierEase | string | undefined {
    if (!e || typeof e === 'string') return e;
    if (e.length !== 4 || e.some(n => typeof n !== 'number')) throw new Error('ease must be [x1, y1, x2, y2]');
    return [e[0], e[1], e[2], e[3]];
}

/** Parses the editor's JSON into curves; throws with a readable message on bad input. */
function fromJson(text: string): CurveOverrides {
    const data = JSON.parse(text) as Record<string, unknown>;
    const out: CurveOverrides = {};
    for (const tr of TRACKS) {
        const keys = data[tr.key] as KeyJson[] | undefined;
        if (!keys) continue;
        out[tr.key] = new Curve(keys.map((k): CurveKey => ({ t: Number(k.t), v: Number(k.v), ease: easeOf(k.ease) as CurveKey['ease'] })));
    }
    const tint = data.tint as ColorKeyJson[] | undefined;
    if (tint) out.tint = new ColorCurve(tint.map((k): ColorKey => ({ t: Number(k.t), color: String(k.color), ease: easeOf(k.ease) as ColorKey['ease'] })));
    return out;
}

/** SVG polyline of a curve over life, scaled to its own range. */
function plot(c: Curve, label: string): string {
    const w = 220, h = 54, n = 60;
    const lo = Math.min(0, c.min), hi = Math.max(lo + 1e-6, c.max);
    const pts: string[] = [];
    for (let i = 0; i <= n; i++) {
        const t = i / n;
        pts.push(`${(t * w).toFixed(1)},${(h - 4 - ((c.evaluate(t) - lo) / (hi - lo)) * (h - 8)).toFixed(1)}`);
    }
    const dots = c.keys.map(k => `<circle cx="${(k.t * w).toFixed(1)}" cy="${(h - 4 - ((k.v - lo) / (hi - lo)) * (h - 8)).toFixed(1)}" r="2.5" fill="#fff"/>`).join('');
    return `<div class="cp-track"><span>${label} <em>${+c.min.toFixed(2)} to ${+c.max.toFixed(2)}</em></span>`
        + `<svg width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#111"/><polyline points="${pts.join(' ')}" fill="none" stroke="#6cf" stroke-width="1.5"/>${dots}</svg></div>`;
}

function gradient(c: ColorCurve): string {
    const stops: string[] = [];
    const rgb: [number, number, number] = [0, 0, 0];
    for (let i = 0; i <= 20; i++) {
        c.evaluateInto(i / 20, rgb);
        const ch = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
        stops.push(`rgb(${ch(rgb[0])},${ch(rgb[1])},${ch(rgb[2])}) ${i * 5}%`);
    }
    return `<div class="cp-track"><span>tint</span><div style="width:220px;height:16px;background:linear-gradient(90deg,${stops.join(',')})"></div></div>`;
}

/** One property per line, its keys inline: easier to edit than JSON.stringify's indenting. */
function format(data: Record<string, unknown>): string {
    const lines = Object.entries(data).map(([k, v]) => ` ${JSON.stringify(k)}: [\n  ${(v as unknown[]).map(x => JSON.stringify(x)).join(',\n  ')}\n ]`);
    return `{\n${lines.join(',\n')}\n}`;
}

const CSS = `
.cp{position:fixed;top:0;left:0;width:250px;max-height:100vh;overflow:auto;background:rgba(0,0,0,.82);color:#ddd;font:12px monospace;padding:10px;box-sizing:border-box;z-index:2}
.cp select,.cp textarea,.cp button{width:100%;box-sizing:border-box;background:#181818;color:#eee;border:1px solid #444;font:12px monospace;margin:4px 0}
.cp textarea{height:220px}
.cp-track{margin:6px 0}.cp-track span{display:block}.cp-track em{color:#888;font-style:normal}
.cp-err{color:#f77;white-space:pre-wrap}.cp-hint{color:#888}
`;

export class CurvePanel {
    private readonly root: HTMLDivElement;
    private readonly select: HTMLSelectElement;
    private readonly plots: HTMLDivElement;
    private readonly editor: HTMLTextAreaElement;
    private readonly error: HTMLDivElement;

    /** `onApply` gets the effect options with the edited curves (or the preset's own, on a new pick). */
    constructor(
        private readonly presets: Record<string, ParticleEffectOptions>,
        initial: string,
        private readonly onApply: (name: string, options: ParticleEffectOptions) => void,
    ) {
        const style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);
        this.root = document.createElement('div');
        this.root.className = 'cp';
        this.root.innerHTML = `<b>Particle curves</b><div class="cp-hint">The effect follows the pointer; click replays a burst.
Keys: t (0 birth, 1 death), v, ease [x1, y1, x2, y2] (CSS cubic-bezier) to the next key.</div>`;
        this.select = document.createElement('select');
        for (const name of Object.keys(presets)) this.select.add(new Option(name, name));
        this.select.value = initial;
        this.plots = document.createElement('div');
        this.editor = document.createElement('textarea');
        this.editor.spellcheck = false;
        const apply = document.createElement('button');
        apply.textContent = 'Apply curves';
        this.error = document.createElement('div');
        this.error.className = 'cp-err';
        this.root.append(this.select, this.plots, this.editor, apply, this.error);
        document.body.appendChild(this.root);

        this.select.addEventListener('change', () => this.pick(this.select.value));
        apply.addEventListener('click', () => this.apply());
        // Keys typed in the editor must not reach the previewer's InputManager
        this.root.addEventListener('keydown', e => e.stopPropagation());
        this.pick(initial);
    }

    private pick(name: string): void {
        const options = this.presets[name];
        this.editor.value = format(toJson(options.particleOptions));
        this.show(options.particleOptions);
        this.error.textContent = '';
        this.onApply(name, options);
    }

    private apply(): void {
        const name = this.select.value;
        const base = this.presets[name];
        try {
            const curves = fromJson(this.editor.value);
            const options: ParticleEffectOptions = { ...base, particleOptions: { ...base.particleOptions, ...curves } };
            this.show(options.particleOptions);
            this.error.textContent = '';
            this.onApply(name, options);
        } catch (e) {
            this.error.textContent = String(e instanceof Error ? e.message : e);
        }
    }

    private show(o: ParticleOptions): void {
        const parts: string[] = [];
        for (const tr of TRACKS) {
            const c = resolveCurve(o[tr.key]);
            if (c) parts.push(plot(c, tr.key));
            else if (tr.start) {
                const a = o[tr.start] ?? tr.fallback;
                parts.push(plot(new Curve([{ t: 0, v: a }, { t: 1, v: o[tr.end!] ?? a }]), `${tr.key} (start / end)`));
            }
        }
        const json = toJson(o).tint as ColorKeyJson[];
        parts.push(gradient(resolveColorCurve(o.tint) ?? new ColorCurve(json.map(k => ({ t: k.t, color: parseInt(k.color.slice(1), 16) })))));
        this.plots.innerHTML = parts.join('');
    }
}
