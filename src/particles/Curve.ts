/**
 * Pure curves for particle properties over a particle's life (#188). No PIXI.
 *
 * A curve is a list of keys (`t` from 0 at birth to 1 at death, value `v`); between two keys the value moves along a
 * CSS-style cubic bezier easing (`ease` on the earlier key, linear when left out). Before the first key and after the
 * last the value holds. Curves are built once (config load) and evaluated per particle per frame without allocating:
 * each eased segment keeps a small lookup table of the bezier, sampled at build time.
 */

/** CSS `cubic-bezier(x1, y1, x2, y2)` control points. x1 and x2 must lie in [0, 1]; y1 / y2 may overshoot. */
export type BezierEase = readonly [x1: number, y1: number, x2: number, y2: number];

/** Common easings, the CSS keywords' control points. */
export const Ease = {
    linear: [0, 0, 1, 1],
    in: [0.42, 0, 1, 1],
    out: [0, 0, 0.58, 1],
    inOut: [0.42, 0, 0.58, 1],
    /** Fast rise, long soft tail (smoke, glows). */
    outQuart: [0.25, 1, 0.5, 1],
    /** Slow start, sudden end (an implosion). */
    inQuart: [0.5, 0, 0.75, 0],
} as const satisfies Record<string, BezierEase>;

/** An easing: control points, or the name of an `Ease` preset (plain data, easy to write by hand or from an editor). */
export type EaseSpec = BezierEase | keyof typeof Ease;

export interface CurveKey {
    /** Life fraction, 0 (birth) to 1 (death). */
    t: number;
    v: number;
    /** How the value moves from this key to the next. Linear when left out. */
    ease?: EaseSpec;
}

function easeOf(e: EaseSpec | undefined): BezierEase | undefined {
    if (e === undefined) return undefined;
    if (typeof e === 'string') {
        const preset = Ease[e];
        if (!preset) throw new Error(`Unknown ease "${e}"`);
        return preset;
    }
    return e;
}

/** Samples per eased segment: the table is linearly interpolated, well under a 1% error for CSS-like easings. */
const EASE_SAMPLES = 48;

/** y of the bezier at x (both in [0, 1]): solves x(s) = x by Newton steps, falling back to bisection. */
export function solveBezierEase(ease: BezierEase, x: number): number {
    const [x1, y1, x2, y2] = ease;
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
    const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
    const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
    const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
    let s = x;
    for (let i = 0; i < 8; i++) {
        const err = sampleX(s) - x;
        if (Math.abs(err) < 1e-7) return ((ay * s + by) * s + cy) * s;
        const d = slopeX(s);
        if (Math.abs(d) < 1e-6) break;
        s -= err / d;
    }
    let lo = 0, hi = 1;
    s = x;
    for (let i = 0; i < 40; i++) {
        const v = sampleX(s);
        if (Math.abs(v - x) < 1e-7) break;
        if (v < x) lo = s; else hi = s;
        s = (lo + hi) / 2;
    }
    return ((ay * s + by) * s + cy) * s;
}

export class Curve {
    readonly keys: readonly CurveKey[];
    private readonly ts: Float64Array;
    private readonly vs: Float64Array;
    /** Per segment (key i to i + 1): the eased fraction at EASE_SAMPLES + 1 even steps, or null when linear. */
    private readonly tables: (Float64Array | null)[];
    /** Smallest and largest value the curve can take, overshoot included (culling reach, tests). */
    readonly min: number;
    readonly max: number;

    constructor(keys: readonly CurveKey[]) {
        if (keys.length === 0) throw new Error('Curve needs at least one key');
        const sorted = [...keys].sort((a, b) => a.t - b.t);
        this.keys = sorted;
        this.ts = Float64Array.from(sorted, k => k.t);
        this.vs = Float64Array.from(sorted, k => k.v);
        this.tables = sorted.slice(0, -1).map(k => {
            const e = easeOf(k.ease);
            if (!e || (e[0] === e[1] && e[2] === e[3])) return null; // on the diagonal: linear
            const table = new Float64Array(EASE_SAMPLES + 1);
            for (let i = 0; i <= EASE_SAMPLES; i++) table[i] = solveBezierEase(e, i / EASE_SAMPLES);
            return table;
        });
        let min = Infinity, max = -Infinity;
        for (let i = 0; i < sorted.length; i++) {
            min = Math.min(min, this.vs[i]);
            max = Math.max(max, this.vs[i]);
            const table = this.tables[i];
            if (!table) continue;
            const a = this.vs[i], d = this.vs[i + 1] - a;
            for (let j = 0; j < table.length; j++) {
                min = Math.min(min, a + d * table[j]);
                max = Math.max(max, a + d * table[j]);
            }
        }
        this.min = min;
        this.max = max;
    }

    /** Value at life fraction `t`. No allocation. */
    evaluate(t: number): number {
        const ts = this.ts, n = ts.length;
        if (t <= ts[0]) return this.vs[0];
        if (t >= ts[n - 1]) return this.vs[n - 1];
        let i = 0;
        while (t >= ts[i + 1]) i++; // particle curves hold a handful of keys: a scan beats a search
        const span = ts[i + 1] - ts[i];
        let u = span > 0 ? (t - ts[i]) / span : 1;
        const table = this.tables[i];
        if (table) {
            const f = u * EASE_SAMPLES;
            const j = Math.min(EASE_SAMPLES - 1, Math.floor(f));
            u = table[j] + (table[j + 1] - table[j]) * (f - j);
        }
        return this.vs[i] + (this.vs[i + 1] - this.vs[i]) * u;
    }

    /** Largest absolute value (culling reach). */
    get maxAbs(): number {
        return Math.max(Math.abs(this.min), Math.abs(this.max));
    }
}

/** A curve through the keys. */
export function curve(...keys: CurveKey[]): Curve {
    return new Curve(keys);
}

/** The old start / end pair as a curve: a straight line (or `ease`) from `start` to `end`. */
export function line(start: number, end: number, ease?: EaseSpec): Curve {
    return new Curve([{ t: 0, v: start, ease }, { t: 1, v: end }]);
}

export interface ColorKey {
    t: number;
    /** 0xRRGGBB, or a '#rrggbb' string. */
    color: number | string;
    ease?: EaseSpec;
}

function rgbOf(color: number | string): number {
    if (typeof color === 'number') return color;
    const n = parseInt(color.replace(/^#|^0x/i, ''), 16);
    if (!Number.isFinite(n)) throw new Error(`Bad colour "${color}"`);
    return n;
}

/** A colour over life: one curve per channel, in [0, 1]. */
export class ColorCurve {
    readonly keys: readonly ColorKey[];
    readonly r: Curve;
    readonly g: Curve;
    readonly b: Curve;

    constructor(keys: readonly ColorKey[]) {
        this.keys = [...keys].sort((a, b) => a.t - b.t);
        const channel = (shift: number) => new Curve(this.keys.map(k => ({ t: k.t, v: ((rgbOf(k.color) >> shift) & 0xff) / 255, ease: k.ease })));
        this.r = channel(16);
        this.g = channel(8);
        this.b = channel(0);
    }

    /** Writes [r, g, b] in [0, 1] (unclamped: an eased overshoot can leave the range) into `out`. No allocation. */
    evaluateInto(t: number, out: [number, number, number]): void {
        out[0] = this.r.evaluate(t);
        out[1] = this.g.evaluate(t);
        out[2] = this.b.evaluate(t);
    }
}

/** A colour curve through the keys. */
export function colorCurve(...keys: ColorKey[]): ColorCurve {
    return new ColorCurve(keys);
}

/**
 * A curve in config: a built `Curve`, or just its keys as plain data (what a hand-edited or editor-written config
 * holds). Plain keys are built once, on first use, and cached by array identity.
 */
export type CurveSpec = Curve | readonly CurveKey[];
export type ColorCurveSpec = ColorCurve | readonly ColorKey[];

const built = new WeakMap<object, Curve | ColorCurve>();

export function resolveCurve(spec: CurveSpec | undefined): Curve | undefined {
    if (spec === undefined || spec instanceof Curve) return spec;
    let c = built.get(spec) as Curve | undefined;
    if (!c) built.set(spec, c = new Curve(spec));
    return c;
}

export function resolveColorCurve(spec: ColorCurveSpec | undefined): ColorCurve | undefined {
    if (spec === undefined || spec instanceof ColorCurve) return spec;
    let c = built.get(spec) as ColorCurve | undefined;
    if (!c) built.set(spec, c = new ColorCurve(spec));
    return c;
}
