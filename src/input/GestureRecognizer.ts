export interface SwipeResult {
    time: number;
    speedPixelsPerSecond: number;
    direction: { x: number; y: number };
}

export interface TouchSample {
    x: number;
    y: number;
    time: number;
}

/** What counts as a flick: a short touch read from its whole start-to-lift vector (#253). */
export interface FlickRule {
    /** A touch held longer than this is a drag, not a flick */
    maxDurationMs: number;
    /** Start-to-lift travel (CSS px) a flick needs; keep it above the tap distance */
    minDistancePx: number;
    /** Average speed (CSS px/s) a flick needs, so a slow short nudge is not one */
    minSpeedPixelsPerSecond: number;
}

/** How a flick's screen speed becomes the ball's speed (`flickSpeedMetersPerSecond`). */
export interface FlickSpeedCurve {
    swipeSpeedScaleExponent: number;
    maxSpeedScaleExponent: number;
    maxSpeedMetersPerSecond: number;
}

export class GestureRecognizer {
    /**
     * Analyses a touch history buffer and returns a SwipeResult if a swipe is detected,
     * or null otherwise. Does not mutate the history array.
     */
    static detectSwipe(
        history: TouchSample[],
        minDistance: number,
        speedThreshold: number
    ): SwipeResult | null {
        if (history.length < 2) return null;

        const first = history[0];
        const last = history[history.length - 1];
        const dt = (last.time - first.time) / 1000; // seconds
        const dx = last.x - first.x;
        const dy = last.y - first.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        const speed = distance / Math.max(dt, 0.001);

        if (distance > minDistance && speed > speedThreshold) {
            return {
                time: last.time,
                speedPixelsPerSecond: speed,
                direction: { x: dx / distance, y: dy / distance },
            };
        }

        return null;
    }

    /**
     * A short touch read as one flick (#253): the direction is the whole start-to-lift vector (the general direction,
     * not wherever the finger was last), the speed its average. Null for a long touch (a drag, whose release keeps the
     * `detectSwipe` window), a short hop or a slow nudge. Very short touches count as at least one 60 Hz frame long,
     * so a single jittery sample cannot produce a huge speed.
     */
    static detectFlick(start: TouchSample, end: TouchSample, rule: FlickRule): SwipeResult | null {
        const durationMs = end.time - start.time;
        if (durationMs > rule.maxDurationMs) return null;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const distance = Math.hypot(dx, dy);
        if (distance < rule.minDistancePx) return null;
        const speed = distance / (Math.max(durationMs, 1000 / 60) / 1000);
        if (speed < rule.minSpeedPixelsPerSecond) return null;
        return {
            time: end.time,
            speedPixelsPerSecond: speed,
            direction: { x: dx / distance, y: dy / distance },
        };
    }
}

/**
 * The ball's speed (m/s) for a flick whose finger speed was `speedMetersPerSecond` (screen px/s already divided by
 * pixels-per-meter and the zoom, so a flick matches the on-screen finger at every zoom): a power curve that damps slow
 * flicks and lifts fast ones. `Player.fixedUpdate` caps the result at `Movement.maxSpeed` on the next step.
 */
export function flickSpeedMetersPerSecond(speedMetersPerSecond: number, curve: FlickSpeedCurve): number {
    if (!(speedMetersPerSecond > 0)) return 0;
    return Math.pow(speedMetersPerSecond, curve.swipeSpeedScaleExponent)
        / Math.pow(curve.maxSpeedMetersPerSecond, curve.maxSpeedScaleExponent);
}
