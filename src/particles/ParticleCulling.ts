/**
 * Pure helpers for particle culling and trail emission (#149, PERF-1 / RISK-7). No PIXI.
 */

interface Variance {
    min?: number;
    max?: number;
    absolute?: boolean;
}

/** The largest value a varied property can take (`ParticleEffect.applyVariance`'s upper end). */
export function maxVaried(base: number, variance?: Variance): number {
    if (!variance) return base;
    if (variance.absolute) return Math.max(variance.min ?? base, variance.max ?? base);
    return Math.max(base * (variance.min ?? 1), base * (variance.max ?? 1));
}

/** A curve's extent (`Curve.maxAbs`): all `particleReach` needs of one. */
interface CurveExtent {
    readonly maxAbs: number;
}

/** What `particleReach` reads from an effect's particle options (px, px/s, seconds; `ParticleOptions`' defaults). */
export interface ReachOptions {
    maxAge: number;
    maxAgeVariance?: Variance;
    speed?: CurveExtent;
    speedVariance?: Variance;
    startSpeed?: number;
    startSpeedVariance?: Variance;
    endSpeed?: number;
    endSpeedVariance?: Variance;
    scaleX?: CurveExtent;
    scaleY?: CurveExtent;
    scaleVariance?: Variance;
    startScaleX?: number;
    startScaleXVariance?: Variance;
    endScaleX?: number;
    endScaleXVariance?: Variance;
    startScaleY?: number;
    startScaleYVariance?: Variance;
    endScaleY?: number;
    endScaleYVariance?: Variance;
    width: number;
    widthVariance?: Variance;
    height: number;
    heightVariance?: Variance;
    spawn?: { radius: number };
}

/** The largest absolute value a property can take: its curve times the largest multiplier, or its start / end pair. */
function maxTrack(
    curve: CurveExtent | undefined, curveVariance: Variance | undefined,
    start: number, startVariance: Variance | undefined, end: number, endVariance: Variance | undefined,
): number {
    if (curve) return curve.maxAbs * Math.abs(maxVaried(1, curveVariance));
    return Math.max(Math.abs(maxVaried(start, startVariance)), Math.abs(maxVaried(end, endVariance)));
}

/**
 * How far (px) a particle can be drawn from where it was emitted: its spawn radius, plus its longest life at its
 * fastest speed, plus half its largest drawn size. A conservative circle around the emitter that holds every particle
 * it emitted, if it stands still.
 */
export function particleReach(o: ReachOptions): number {
    const age = maxVaried(o.maxAge, o.maxAgeVariance);
    const startSpeed = o.startSpeed ?? 0;
    const speed = maxTrack(o.speed, o.speedVariance, startSpeed, o.startSpeedVariance, o.endSpeed ?? startSpeed, o.endSpeedVariance);
    const sx = o.startScaleX ?? 1, sy = o.startScaleY ?? 1;
    const scale = Math.max(
        maxTrack(o.scaleX, o.scaleVariance, sx, o.startScaleXVariance, o.endScaleX ?? sx, o.endScaleXVariance),
        maxTrack(o.scaleY, o.scaleVariance, sy, o.startScaleYVariance, o.endScaleY ?? sy, o.endScaleYVariance),
    );
    const size = Math.max(maxVaried(o.width, o.widthVariance), maxVaried(o.height, o.heightVariance)) * scale;
    return (o.spawn?.radius ?? 0) + age * speed + size * 0.5;
}

/** A world-px rectangle (the camera's view). */
export interface ViewRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** True when the circle (x, y, r) touches the rectangle grown by `margin` on every side. */
export function circleInView(x: number, y: number, r: number, view: ViewRect, margin: number): boolean {
    const left = view.x - margin, top = view.y - margin;
    const right = view.x + view.width + margin, bottom = view.y + view.height + margin;
    const cx = Math.max(left, Math.min(x, right));
    const cy = Math.max(top, Math.min(y, bottom));
    const dx = x - cx, dy = y - cy;
    return dx * dx + dy * dy <= r * r;
}

/**
 * Where in the frame (0 = its start, 1 = its end) a particle emitted with `leftover` seconds of the frame still to run
 * was due: the emitter places it that far between its previous and current position, so a fast emitter leaves an even
 * trail instead of a knot at the end-of-frame position (RISK-7).
 */
export function emissionFraction(leftover: number, dt: number): number {
    if (!(dt > 0)) return 1;
    return Math.max(0, Math.min(1, 1 - leftover / dt));
}
