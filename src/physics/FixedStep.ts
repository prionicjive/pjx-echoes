// Pure fixed-timestep clock (no Planck / PIXI): how many physics steps a frame runs, and how far the frame
// sits between the last two steps (for render interpolation).

/** Slack for float error in `acc / step`, so a frame exactly one step long never reads as 0.99999 steps. */
const STEP_EPSILON = 1e-9;

/**
 * Turns variable frame times into a whole number of fixed physics steps.
 *
 * - `advance(dt)` adds the frame time to an accumulator and returns the steps to run now. A frame time within
 *   `snapSeconds` of a whole number of steps is snapped to it first, so rAF jitter on a 60 Hz display gives one
 *   step every frame instead of an occasional 0 or 2.
 * - At most `maxSteps` run per frame. Whole steps beyond that are dropped (a long hitch plays slightly slow
 *   instead of spiralling), and the fractional remainder is kept.
 * - `alpha` (0..1) is the leftover time as a fraction of a step: where this frame sits between the previous step
 *   and the latest one. Visuals interpolate with it.
 */
export class FixedStepClock {
    private acc = 0;
    private _alpha = 0;

    constructor(
        readonly stepSeconds: number,
        private readonly maxSteps: number,
        private readonly snapSeconds: number,
    ) {}

    /** Where the current frame sits between the previous and the latest step: 0 = previous, approaching 1 = latest. */
    get alpha(): number {
        return this._alpha;
    }

    advance(dtSeconds: number): number {
        const step = this.stepSeconds;
        let dt = Math.max(0, dtSeconds);
        const whole = Math.round(dt / step);
        if (whole >= 1 && Math.abs(dt - whole * step) < this.snapSeconds) dt = whole * step;

        this.acc += dt;
        const due = Math.floor(this.acc / step + STEP_EPSILON);
        this.acc = Math.max(0, this.acc - due * step); // anything past maxSteps is dropped with it
        this._alpha = Math.min(this.acc / step, 1);
        return Math.min(due, this.maxSteps);
    }

    /** Drops the accumulated time (level swap, paused physics), so the next frame never bursts. */
    reset(): void {
        this.acc = 0;
        this._alpha = 0;
    }
}

/** A body pose in physics space: meters and radians. */
export interface Pose {
    x: number;
    y: number;
    angle: number;
}

/**
 * Blends two poses into `out` (no allocation). Planck angles are not wrapped (they grow past ±π), so a plain lerp
 * is the shortest path between consecutive steps.
 */
export function lerpPose(from: Pose, to: Pose, t: number, out: Pose): Pose {
    out.x = from.x + (to.x - from.x) * t;
    out.y = from.y + (to.y - from.y) * t;
    out.angle = from.angle + (to.angle - from.angle) * t;
    return out;
}
