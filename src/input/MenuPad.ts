import type { MenuIntent, NavDir } from './MenuNav';

/** Standard-mapping indices. */
const BUTTON_A = 0;
const BUTTON_B = 1;
const BUTTON_START = 9;
/** The held axis keeps the stick until the other one leads by this factor. */
const AXIS_STICKINESS = 1.3;
const DPAD: readonly (readonly [number, NavDir])[] = [[12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']];

export interface MenuPadOptions {
    /** Stick magnitude (after the input deadzone, 0..1) that starts a move. */
    stickEngage: number;
    /** Magnitude below which an engaged stick counts as released (hysteresis: < engage). */
    stickRelease: number;
    /** Pause after the first move before it starts repeating. */
    repeatDelayMs: number;
    /** Gap between repeats. */
    repeatIntervalMs: number;
}

/** The slice of `GamepadState` the menu reads. */
export interface MenuPadInput {
    connected: boolean;
    leftStick: { x: number; y: number };
    isDown: readonly boolean[];
}

/**
 * Gamepad → `MenuIntent`s (pure: time is passed in). D-pad and Left Stick share one directional channel with an
 * initial delay and a repeat interval; A / B / Start fire once per press.
 *
 * It keeps its own button baseline (from `isDown`) rather than trusting the poll's `justPressed`, so `arm()` can
 * make a button that is already held (the Start press that opened the pause menu, a stick still tilted) wait for
 * release before it can fire. Without that the menu would see the opening press as a new one and close at once.
 *
 * A pad that disconnects and comes back is re-armed the same way, so a button held through the reconnect (A
 * pressed to wake a Bluetooth pad) is not a press. The first connection is not: browsers only expose a pad after
 * a button press, and that press (Start on the boot screen) must still count.
 */
export class MenuPad {
    private prevDown: boolean[] = [];
    private stickDir: NavDir | null = null;
    private heldDir: NavDir | null = null;
    private nextRepeatAt = 0;
    private blocked = false;
    /** A pad has been connected at least once (so a later disconnect is a reconnect, not the first reveal). */
    private seenConnected = false;
    private rearmOnConnect = false;

    constructor(private readonly options: MenuPadOptions) {}

    /** Call when the menu opens: whatever is held right now must be released before it can act. */
    arm(input: MenuPadInput): void {
        this.prevDown = input.connected ? [...input.isDown] : [];
        this.stickDir = null;
        this.heldDir = null;
        this.blocked = input.connected && this.direction(input) !== null;
    }

    update(input: MenuPadInput, nowMs: number): MenuIntent[] {
        if (!input.connected) {
            this.prevDown = [];
            this.stickDir = null;
            this.heldDir = null;
            this.blocked = false;
            if (this.seenConnected) this.rearmOnConnect = true;
            return [];
        }
        this.seenConnected = true;
        if (this.rearmOnConnect) {
            this.rearmOnConnect = false;
            this.arm(input);
            return [];
        }
        const out: MenuIntent[] = [];

        const dir = this.direction(input);
        if (dir === null) {
            this.heldDir = null;
            this.blocked = false;
        } else if (!this.blocked) {
            if (dir !== this.heldDir) {
                out.push(dir);
                this.heldDir = dir;
                this.nextRepeatAt = nowMs + this.options.repeatDelayMs;
            } else if (nowMs >= this.nextRepeatAt) {
                out.push(dir);
                this.nextRepeatAt = nowMs + this.options.repeatIntervalMs;
            }
        }

        if (this.pressed(input, BUTTON_A)) out.push('confirm');
        if (this.pressed(input, BUTTON_B)) out.push('back');
        if (this.pressed(input, BUTTON_START)) out.push('start');
        this.prevDown = [...input.isDown];
        return out;
    }

    private pressed(input: MenuPadInput, button: number): boolean {
        return !!input.isDown[button] && !this.prevDown[button];
    }

    /** D-pad wins over the stick; the stick is quantised to its dominant axis, with hysteresis. */
    private direction(input: MenuPadInput): NavDir | null {
        for (const [button, dir] of DPAD) if (input.isDown[button]) return dir;

        const { x, y } = input.leftStick;
        const mag = Math.hypot(x, y);
        const threshold = this.stickDir ? this.options.stickRelease : this.options.stickEngage;
        if (mag < threshold) {
            this.stickDir = null;
            return null;
        }
        // Dominant axis, biased toward the axis already held so a stick near a diagonal doesn't flip-flop
        const ax = Math.abs(x), ay = Math.abs(y);
        const heldHorizontal = this.stickDir === 'left' || this.stickDir === 'right';
        const horizontal = this.stickDir === null ? ax >= ay : heldHorizontal ? ax * AXIS_STICKINESS >= ay : ax > ay * AXIS_STICKINESS;
        const next: NavDir = horizontal ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up');
        this.stickDir = next;
        return next;
    }
}
