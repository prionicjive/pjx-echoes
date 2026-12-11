/**
 * The player's trail as data (ARCH-2a, #155): a ring buffer of body positions in meters, one per physics step, and
 * the trail's length in seconds, which a Sentry pickup grows (`lengthen`, capped).
 *
 * The particle trail takes its lifetime from `lengthSeconds` (the emitter still follows the interpolated sprite);
 * gameplay that needs where the player has been (Echo Flare, #157) reads `pointsWithin` instead of the particles.
 * The buffer holds enough steps for the cap, so lengthening never loses history.
 *
 * Pure: no PIXI, no Planck.
 */
import type { Point } from '../utils/types';

export interface TrailHistoryOptions {
    /** Physics step, seconds (1 / `PhysicsConfig.Step.hz`). */
    stepSeconds: number;
    /** Trail length a new player starts with, seconds (the trail particles' base `maxAge`). */
    initialSeconds: number;
    /** Seconds each Sentry pickup adds. */
    incrementSeconds: number;
    /** Longest the trail grows, seconds. */
    capSeconds: number;
}

export class TrailHistory {
    private readonly xs: Float64Array;
    private readonly ys: Float64Array;
    /** Slot the next `record` writes. */
    private head = 0;
    /** Points recorded so far, up to the capacity. */
    private size = 0;
    private seconds: number;

    constructor(private readonly options: Readonly<TrailHistoryOptions>) {
        const capacity = Math.ceil(Math.max(options.capSeconds, options.initialSeconds) / options.stepSeconds) + 1;
        this.xs = new Float64Array(capacity);
        this.ys = new Float64Array(capacity);
        this.seconds = options.initialSeconds;
    }

    /** How long the trail lasts, seconds. */
    get lengthSeconds(): number {
        return this.seconds;
    }

    /** Points the buffer can hold (enough for the capped length). */
    get capacity(): number {
        return this.xs.length;
    }

    /** Points recorded so far (up to `capacity`), however old. */
    get recorded(): number {
        return this.size;
    }

    /** A Sentry pickup: the trail lasts `incrementSeconds` longer, up to the cap. Returns the new length. */
    lengthen(): number {
        this.seconds = Math.min(this.seconds + this.options.incrementSeconds, this.options.capSeconds);
        return this.seconds;
    }

    /** Once per physics step: the body's position, meters. */
    record(x: number, y: number): void {
        this.xs[this.head] = x;
        this.ys[this.head] = y;
        this.head = (this.head + 1) % this.xs.length;
        if (this.size < this.xs.length) this.size++;
    }

    /**
     * Calls `visit` for each point no older than the trail's length (or `seconds`, if given), newest first;
     * `age` is in seconds (0 = the latest step). Allocation-free; return true from `visit` to stop early.
     */
    pointsWithin(visit: (x: number, y: number, age: number) => boolean | void, seconds = this.seconds): void {
        const n = Math.min(this.size, Math.floor(seconds / this.options.stepSeconds) + 1);
        const cap = this.xs.length;
        for (let i = 0; i < n; i++) {
            const slot = (this.head - 1 - i + cap) % cap;
            if (visit(this.xs[slot], this.ys[slot], i * this.options.stepSeconds) === true) return;
        }
    }

    /** The latest recorded point, or null before the first step. Returns a new object: not for per-frame code. */
    latest(): Point | null {
        if (this.size === 0) return null;
        const slot = (this.head - 1 + this.xs.length) % this.xs.length;
        return { x: this.xs[slot], y: this.ys[slot] };
    }
}
