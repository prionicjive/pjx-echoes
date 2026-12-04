import { Config } from "../config/Config";
import { Point } from "../utils/types";
import type { GamepadState, KeyState, PointerState, TouchState } from "./InputManager";

/** Device-independent player intent. */
export interface PlayerActions {
    /** Analog stick or WASD/Arrow normalized vector (magnitude 0..1) */
    moveVector: Point | null;
    /** Screen-space target when holding touch or mouse */
    attractorScreenPos: Point | null;
    /** Flick velocity in px/sec on touch release */
    swipeVelocityPx: Point | null;
    /** Screen-space position on non-swipe pointer/touch release */
    pointerReleasedScreenPos: Point | null;
    /** True on the frame LIDAR should fire (Space, double-tap, Gamepad A/RB) */
    fireLidar: boolean;
    /** True on the frame the skin preview should advance (K) */
    cycleSkin: boolean;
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

/** Key / button bindings. Edit here to remap. Gamepad indices follow the W3C "standard" mapping. */
const ActionBindings = {
    fireLidar: { keys: [' '], gamepadButtons: [0, 5] }, // Space; A, RB
    cycleSkin: { keys: ['k', 'K'] }, // Temporary live skin preview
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

function resolveMoveVector(input: InputSnapshot): Point | null {
    // Gamepad stick (already deadzoned and rescaled to 0..1 magnitude)
    if (input.gamepad.connected) {
        const { x, y } = input.gamepad.leftStick;
        if (x !== 0 || y !== 0) return { x, y };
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

export function resolvePlayerActions(input: InputSnapshot): PlayerActions {
    const { pointer, touchState, gamepad, keys } = input;

    const fireBinding = ActionBindings.fireLidar;
    const fireLidar =
        fireBinding.keys.some(k => keys.get(k)?.justPressed) ||
        fireBinding.gamepadButtons.some(b => gamepad.justPressed[b]) ||
        input.doubleTapped;

    const attractorScreenPos = pointer.isDown ? { ...pointer.screen } : null;

    let swipeVelocityPx: Point | null = null;
    let pointerReleasedScreenPos: Point | null = null;
    if (!pointer.isDown && pointer.justReleased) {
        const recentSwipe = touchState.lastSwipeTime > 0 &&
            (performance.now() - touchState.lastSwipeTime) < Config.Movement.Gesture.swipeReleaseWindowInMs;
        if (recentSwipe) {
            swipeVelocityPx = {
                x: touchState.lastSwipeDirection.x * touchState.lastSwipeSpeedPixelsPerSecond,
                y: touchState.lastSwipeDirection.y * touchState.lastSwipeSpeedPixelsPerSecond,
            };
        } else {
            pointerReleasedScreenPos = { ...pointer.screen };
        }
    }

    const cycleSkin = ActionBindings.cycleSkin.keys.some(k => keys.get(k)?.justPressed);

    const toggleMute = ActionBindings.toggleMute.keys.some(k => keys.get(k)?.justPressed);

    const pause = ActionBindings.pause.keys.some(k => keys.get(k)?.justPressed) ||
        ActionBindings.pause.gamepadButtons.some(b => gamepad.justPressed[b]);

    return {
        moveVector: resolveMoveVector(input),
        attractorScreenPos,
        swipeVelocityPx,
        pointerReleasedScreenPos,
        fireLidar,
        cycleSkin,
        toggleMute,
        pause,
        zoomImpulse: input.zoomImpulse,
        zoomRate: resolveZoomRate(input),
        zoomReset: ActionBindings.zoomReset.keys.some(k => keys.get(k)?.justPressed),
    };
}
