/**
 * Gameplay gamepad helpers (pure: time is passed in). `InputManager.pollGamepad` feeds both once per poll.
 *
 * - `PadButtonEdges`: per-button `justPressed` edges, with the same reconnect rule as `MenuPad`.
 * - `StickSnapBackFilter`: drops the thumbstick's spring-back overshoot through center on release.
 */

/** A button is pressed this poll when it is down now and was not down on the previous poll. */
export function padJustPressed(isDown: readonly boolean[], prevDown: readonly boolean[]): boolean[] {
    return isDown.map((down, i) => down && !prevDown[i]);
}

/**
 * `justPressed` per button across polls. A pad that disconnects and comes back takes its first connected poll as
 * the baseline, so a button held through the reconnect (A pressed to wake a Bluetooth pad, Start still down) is
 * not a press: no stray LIDAR pulse or pause. The first connection is not re-armed: browsers only expose a pad
 * after a button press, and that press (Start on the boot screen) must still count.
 */
export class PadButtonEdges {
    private prevDown: readonly boolean[] = [];
    private seenConnected = false;
    private rearmOnConnect = false;

    /** `isDown` of the connected pad, or `null` when none is connected. Returns this poll's `justPressed`. */
    update(isDown: readonly boolean[] | null): boolean[] {
        if (!isDown) {
            this.prevDown = [];
            if (this.seenConnected) this.rearmOnConnect = true;
            return [];
        }
        this.seenConnected = true;
        if (this.rearmOnConnect) {
            this.rearmOnConnect = false;
            this.prevDown = [...isDown];
            return isDown.map(() => false);
        }
        const justPressed = padJustPressed(isDown, this.prevDown);
        this.prevDown = [...isDown];
        return justPressed;
    }
}

export interface SnapBackOptions {
    enabled: boolean;
    /** How long after a rapid release opposite readings are suppressed. */
    windowMs: number;
    /** Raw magnitude drop rate (units / s) that counts as a release. */
    releaseDropPerSecond: number;
    /** Opposite readings at or above this are an intentional throw (never suppressed). */
    maxMagnitude: number;
    /** Angle from the last stick direction that counts as "opposite". */
    minReversalAngleDeg: number;
}

/**
 * Snap-back filter. Feed it EVERY poll with the raw (pre-deadzone) stick, inside the deadzone too: a release
 * usually lands in the deadzone, and the window must open (and the history move on) right there, not on the
 * stick's next reading outside it, or the window would start late and a stale magnitude / direction would judge
 * the next push.
 *
 * A rapid drop toward center opens a short window; while open, readings pointing away from the last stick
 * direction with magnitude below `maxMagnitude` are the spring-back overshoot and are suppressed. A stronger push
 * (intentional throw) or window expiry resumes normal input.
 */
export class StickSnapBackFilter {
    private prevMag = 0;
    private lastPollMs: number;
    private windowUntilMs = 0;
    private dir: { x: number; y: number } | null = null;

    constructor(private readonly options: SnapBackOptions, nowMs: number) {
        this.lastPollMs = nowMs;
    }

    /** Returns true when this reading should be treated as zero. `deadzone` is the radial stick deadzone. */
    suppress(rx: number, ry: number, deadzone: number, nowMs: number): boolean {
        const cfg = this.options;
        const mag = Math.hypot(rx, ry);
        const dt = Math.max(0.001, (nowMs - this.lastPollMs) / 1000);
        const prevMag = this.prevMag;
        this.lastPollMs = nowMs;
        this.prevMag = mag;
        if (!cfg.enabled) return false;

        // Rapid drop from an active tilt toward center opens the window (not re-extended while open)
        if (nowMs >= this.windowUntilMs && prevMag > deadzone && (prevMag - mag) / dt >= cfg.releaseDropPerSecond) {
            this.windowUntilMs = nowMs + cfg.windowMs;
        }

        if (nowMs >= this.windowUntilMs) {
            this.dir = mag > deadzone ? { x: rx / mag, y: ry / mag } : null;
            return false;
        }
        if (mag >= cfg.maxMagnitude) {
            // Intentional throw: close the window and follow the stick again
            this.windowUntilMs = 0;
            this.dir = { x: rx / mag, y: ry / mag };
            return false;
        }
        if (this.dir && mag > deadzone) {
            const dot = (rx / mag) * this.dir.x + (ry / mag) * this.dir.y;
            if (dot < Math.cos(cfg.minReversalAngleDeg * Math.PI / 180)) return true;
            this.dir = { x: rx / mag, y: ry / mag };
        }
        return false;
    }

    /** Forget the history (pad gone, input unlocked after a transition). */
    reset(nowMs: number): void {
        this.prevMag = 0;
        this.lastPollMs = nowMs;
        this.windowUntilMs = 0;
        this.dir = null;
    }
}
