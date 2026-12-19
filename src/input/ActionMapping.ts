import { Config } from "../config/Config";
import { Point } from "../utils/types";
import type { GamepadState, KeyState, PointerState, TouchState } from "./InputManager";

/** Device-independent player intent. */
export interface PlayerActions {
    /** Analog stick or WASD/Arrow normalized vector (magnitude 0..1) */
    moveVector: Point | null;
    /** Screen-space target when holding touch or mouse (or, in the mouse follow scheme, the hovering cursor) */
    attractorScreenPos: Point | null;
    /**
     * True when the attractor is the hovering cursor (mouse follow scheme, no button held): resting on the ball
     * then coasts instead of stopping it dead (#142).
     */
    attractorHover: boolean;
    /**
     * Gamepad Thrust with A released: the stick's unit direction, which turns the coasting momentum without adding
     * force (owner play-test, 2026-12-11). Null otherwise.
     */
    coastDirection: Point | null;
    /** False when this frame's steering must not snap the velocity onto the new direction (mouse, `?debug` Snap off). */
    snapDirection: boolean;
    /** Flick velocity in px/sec on touch release */
    swipeVelocityPx: Point | null;
    /** Screen-space position on non-swipe pointer/touch release */
    pointerReleasedScreenPos: Point | null;
    /** True on the frame LIDAR should fire (Space, double-tap; pad A / Y / RB, or Y / RB in the thrust scheme) */
    fireLidar: boolean;
    /** True on the frame a transition card may be skipped: LIDAR, pause, or pad A in either scheme (#142) */
    skipCard: boolean;
    /** True on the frame audio mute should toggle (M) */
    toggleMute: boolean;
    /** True on the frame the pause menu should open (Esc, gamepad Start). Edge only: holding it never repeats. */
    pause: boolean;
    /** One-shot log-space zoom change this frame (wheel / pinch). Positive = zoom in. */
    zoomImpulse: number;
    /** Held zoom rate, -1..1 (keys, analog triggers, D-pad). Positive = zoom in. Multiply by dt. */
    zoomRate: number;
    /** True on the frame zoom should snap back to default (0) */
    zoomReset: boolean;
}

/** Raw device state consumed by the mapping. */
export interface InputSnapshot {
    pointer: PointerState;
    touchState: TouchState;
    gamepad: GamepadState;
    keys: Map<string, KeyState>;
    doubleTapped: boolean;
    /** Accumulated wheel/pinch log-zoom since last frame */
    zoomImpulse: number;
}

/** Per-device control choices (persisted `ControlSettings`, plus the `?debug` mouse toggles, FEEL-7). */
export interface ControlSchemes {
    /** Gamepad thrust: the stick aims, A thrusts; Y / RB fire LIDAR. */
    padThrust: boolean;
    /** Mouse follow: the ball follows the hovering cursor with no button held. */
    mouseFollow: boolean;
    /** `?debug` Snap off: mouse steering keeps the ball's momentum instead of snapping onto the cursor direction. */
    mouseNoSnap: boolean;
}

export const DEFAULT_SCHEMES: Readonly<ControlSchemes> = Object.freeze({ padThrust: false, mouseFollow: false, mouseNoSnap: false });

/** Key / button bindings. Edit here to remap. Gamepad indices follow the W3C "standard" mapping. */
export const ActionBindings = {
    fireLidar: { keys: [' '], gamepadButtons: [0, 3, 5] }, // Space; A, Y, RB
    fireLidarThrust: { gamepadButtons: [3, 5] }, // Thrust scheme: Y, RB (A thrusts)
    thrust: { gamepadButtons: [0] }, // Thrust scheme: A applies force along the stick
    toggleMute: { keys: ['m', 'M'] },
    pause: { keys: ['Escape'], gamepadButtons: [9] }, // Esc; Start / Menu
    zoomIn: { keys: ['=', '+'], gamepadTrigger: 7, gamepadButtons: [12] },   // RT (analog), D-pad Up
    zoomOut: { keys: ['-', '_'], gamepadTrigger: 6, gamepadButtons: [13] },  // LT (analog), D-pad Down
    zoomReset: { keys: ['0'] },
    moveLeft: { keys: ['a', 'A', 'ArrowLeft'] },
    moveRight: { keys: ['d', 'D', 'ArrowRight'] },
    moveUp: { keys: ['w', 'W', 'ArrowUp'] },
    moveDown: { keys: ['s', 'S', 'ArrowDown'] },
};

const anyKeyDown = (keys: Map<string, KeyState>, names: string[]) =>
    names.some(k => keys.get(k)?.isDown);

function resolveMoveVector(input: InputSnapshot, schemes: ControlSchemes): Point | null {
    // Gamepad stick (already deadzoned and rescaled to 0..1 magnitude)
    if (input.gamepad.connected) {
        const { x, y } = input.gamepad.leftStick;
        if (x !== 0 || y !== 0) {
            if (!schemes.padThrust) return { x, y };
            // Thrust: the stick only aims; A pushes at full force along it. Inside the deadzone there is no aim, so
            // no thrust (the ball coasts), A held or not
            if (ActionBindings.thrust.gamepadButtons.some(b => input.gamepad.isDown[b])) {
                const len = Math.hypot(x, y);
                return { x: x / len, y: y / len };
            }
        }
    }

    // Keyboard
    const kx = (anyKeyDown(input.keys, ActionBindings.moveRight.keys) ? 1 : 0)
        - (anyKeyDown(input.keys, ActionBindings.moveLeft.keys) ? 1 : 0);
    const ky = (anyKeyDown(input.keys, ActionBindings.moveDown.keys) ? 1 : 0)
        - (anyKeyDown(input.keys, ActionBindings.moveUp.keys) ? 1 : 0);
    if (kx === 0 && ky === 0) return null;
    const len = Math.hypot(kx, ky);
    return { x: kx / len, y: ky / len };
}

/** Gamepad Thrust only: the stick's direction while it is deflected and A is up (it steers the coast). */
function resolveCoastDirection(input: InputSnapshot, schemes: ControlSchemes): Point | null {
    if (!schemes.padThrust || !input.gamepad.connected) return null;
    const { x, y } = input.gamepad.leftStick;
    if (x === 0 && y === 0) return null;
    if (ActionBindings.thrust.gamepadButtons.some(b => input.gamepad.isDown[b])) return null;
    const len = Math.hypot(x, y);
    return { x: x / len, y: y / len };
}

function resolveZoomRate(input: InputSnapshot): number {
    const { keys, gamepad } = input;
    const inB = ActionBindings.zoomIn;
    const outB = ActionBindings.zoomOut;
    let rate = (anyKeyDown(keys, inB.keys) ? 1 : 0) - (anyKeyDown(keys, outB.keys) ? 1 : 0);
    if (gamepad.connected) {
        const down = (btns: number[]) => btns.some(b => gamepad.isDown[b]) ? 1 : 0;
        rate += (gamepad.buttonValues[inB.gamepadTrigger] ?? 0) - (gamepad.buttonValues[outB.gamepadTrigger] ?? 0);
        rate += down(inB.gamepadButtons) - down(outB.gamepadButtons);
    }
    return Math.max(-1, Math.min(1, rate));
}

export function resolvePlayerActions(input: InputSnapshot, schemes: ControlSchemes = DEFAULT_SCHEMES): PlayerActions {
    const { pointer, touchState, gamepad, keys } = input;

    const fireBinding = ActionBindings.fireLidar;
    const padFire = schemes.padThrust ? ActionBindings.fireLidarThrust.gamepadButtons : fireBinding.gamepadButtons;
    const fireLidar =
        fireBinding.keys.some(k => keys.get(k)?.justPressed) ||
        padFire.some(b => gamepad.justPressed[b]) ||
        input.doubleTapped;

    const mouse = pointer.kind === 'mouse';
    const hover = !pointer.isDown && mouse && pointer.hovering && schemes.mouseFollow;
    const attractorScreenPos = pointer.isDown || hover ? { ...pointer.screen } : null;

    let swipeVelocityPx: Point | null = null;
    let pointerReleasedScreenPos: Point | null = null;
    // FEEL-6: a touch release always coasts, near the ball too; the mouse's release-to-stop stays in its existing
    // scheme only (in follow the cursor keeps steering after a release)
    if (!pointer.isDown && pointer.justReleased) {
        const recentSwipe = touchState.lastSwipeTime > 0 &&
            (performance.now() - touchState.lastSwipeTime) < Config.Movement.Gesture.swipeReleaseWindowInMs;
        if (recentSwipe) {
            swipeVelocityPx = {
                x: touchState.lastSwipeDirection.x * touchState.lastSwipeSpeedPixelsPerSecond,
                y: touchState.lastSwipeDirection.y * touchState.lastSwipeSpeedPixelsPerSecond,
            };
        } else if (mouse && !schemes.mouseFollow) {
            pointerReleasedScreenPos = { ...pointer.screen };
        }
    }

    const toggleMute = ActionBindings.toggleMute.keys.some(k => keys.get(k)?.justPressed);

    const pause = ActionBindings.pause.keys.some(k => keys.get(k)?.justPressed) ||
        ActionBindings.pause.gamepadButtons.some(b => gamepad.justPressed[b]);

    const padA = ActionBindings.thrust.gamepadButtons.some(b => gamepad.justPressed[b]);

    return {
        moveVector: resolveMoveVector(input, schemes),
        coastDirection: resolveCoastDirection(input, schemes),
        attractorScreenPos,
        attractorHover: hover,
        snapDirection: !(attractorScreenPos && mouse && schemes.mouseNoSnap),
        swipeVelocityPx,
        pointerReleasedScreenPos,
        fireLidar,
        skipCard: fireLidar || pause || padA,
        toggleMute,
        pause,
        zoomImpulse: input.zoomImpulse,
        zoomRate: resolveZoomRate(input),
        zoomReset: ActionBindings.zoomReset.keys.some(k => keys.get(k)?.justPressed),
    };
}
