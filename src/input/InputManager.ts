import { padFamilyOf, type InputDevice, type PadFamily } from './InputPrompts';
import { Config } from "../config/Config";
import { Point } from "../utils/types";
import { GestureRecognizer } from "./GestureRecognizer";
import { type ControlSchemes, PlayerActions, resolvePlayerActions } from "./ActionMapping";

/** A mousemove this soon after a touch ends is the browser's compatibility event, not a mouse (ms). */
const TOUCH_MOUSE_GRACE_MS = 800;
import { pressKey, releaseKey } from "./KeyEdges";
import { isSteeringButton } from "./MouseButtons";
import { PadButtonEdges, StickSnapBackFilter } from "./PadEdges";
import { rumbleActuator, sanitizeRumble, type HapticEvent } from "./Haptics";

export interface PointerState {
    screen: Point,
    isDown: boolean,
    justReleased: boolean,
    /** The device that last moved or pressed the pointer: the mouse follow scheme and FEEL-6 tell them apart. */
    kind: 'mouse' | 'touch',
    /** The mouse cursor is over the canvas (mouse follow scheme: it steers with no button held). */
    hovering: boolean,
}

export interface TouchState {
    active: boolean,
    startTime: number,
    startPos: { x: number, y: number },
    lastPos: { x: number, y: number },
    history: { x: number, y: number, time: number }[],
    lastSwipeTime: number,
    lastSwipeSpeedPixelsPerSecond: number,
    lastSwipeDirection: { x: number, y: number },
}

export interface KeyState {
    isDown: boolean,
    justPressed: boolean,
    justReleased: boolean,
}

export interface KeysState {
    keys: Map<string, KeyState>
}

export interface GamepadState {
    connected: boolean;
    /** Left stick after radial deadzone, rescaled so magnitude spans 0..1 */
    leftStick: { x: number; y: number };
    /** Indexed by standard-mapping button index */
    isDown: boolean[];
    justPressed: boolean[];
    /** Analog value (0..1) per button; triggers report pull depth here */
    buttonValues: number[];
}

export class InputManager {
    private pointer: PointerState = {
        screen: { x: 0, y: 0 },
        isDown: false,
        justReleased: false,
        kind: 'mouse',
        hovering: false,
    };

    private touchState: TouchState = {
        active: false,
        startTime: 0,
        startPos: { x: 0, y: 0 },
        lastPos: { x: 0, y: 0 },
        history: [],
        lastSwipeTime: 0,
        lastSwipeSpeedPixelsPerSecond: 0,
        lastSwipeDirection: { x: 0, y: 0 },
    };

    private keysState: KeysState = {
        keys: new Map<string, KeyState>()
    }
    /** Which key each physical key (`e.code`) is holding down, so its keyup releases that key (see `releaseKey`). */
    private readonly keyByCode = new Map<string, string>();

    private lastTapTime = 0;
    private doubleTapped = false;
    private lastTouchEndAt = -Infinity;

    /** The pad read on the last poll (its `vibrationActuator` plays the haptics, #143). */
    private pad: Gamepad | null = null;
    /** The pad is the device in use: its last input came after any key, mouse or touch press (haptics, #143). */
    private padInUse = false;
    /** The last non-pad device pressed (a mouse counts as the keyboard); before any, a coarse pointer means touch. */
    private lastDevice: 'keyboard' | 'touch' =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard';
    private gamepadState: GamepadState = {
        connected: false,
        leftStick: { x: 0, y: 0 },
        isDown: [],
        justPressed: [],
        buttonValues: [],
    };
    /** Button edges; a pad that reconnects re-arms, so a button held through it is not a press. */
    private readonly padEdges = new PadButtonEdges();
    /** Fed every poll, inside the deadzone too (see `StickSnapBackFilter`). */
    private readonly snapBack = new StickSnapBackFilter(Config.Movement.Gamepad.SnapBack, performance.now());

    // Zoom input (consumed per frame through ActionMapping)
    private zoomImpulse = 0;       // Accumulated log-zoom from wheel + pinch since last frame()
    private activeTouches = 0;     // Fingers currently on the screen
    private pinching = false;      // 2+ fingers down
    private lastPinchDist = 0;
    // After a pinch begins, ignore single-finger input until ALL fingers lift so the remaining
    // finger can't become an attractor, swipe, tap or release-stop
    private suppressUntilAllUp = false;

    constructor(canvas: HTMLCanvasElement) {
        // Own all touch gestures on the canvas (no browser page zoom / scroll / double-tap zoom)
        canvas.style.touchAction = 'none';
        canvas.addEventListener('wheel', this.onWheel.bind(this), { passive: false });
        canvas.addEventListener('gesturestart', e => e.preventDefault()); // iOS Safari page pinch

        canvas.addEventListener('mousedown', this.onMouseDown.bind(this));
        // No context menu on the canvas: it would swallow the right button's mouseup (right never steers anyway)
        canvas.addEventListener('contextmenu', e => e.preventDefault());
        // On window, not the canvas: a drag released outside the canvas (or the browser window, which the
        // browser still reports to a drag that began in the page) must end the attractor
        window.addEventListener('mouseup', this.onMouseUp.bind(this));
        canvas.addEventListener('mousemove', this.onMouseMove.bind(this));
        // The cursor left the canvas (or went over a DOM overlay): the follow scheme stops steering
        canvas.addEventListener('mouseleave', () => { this.pointer.hovering = false; });

        canvas.addEventListener('touchstart', this.onTouchStart.bind(this));
        canvas.addEventListener('touchend', this.onTouchEnd.bind(this));
        canvas.addEventListener('touchcancel', this.onTouchEnd.bind(this));
        canvas.addEventListener('touchmove', this.onTouchMove.bind(this), { passive: false });

        window.addEventListener('keydown', this.onKeyDown.bind(this));
        window.addEventListener('keyup', this.onKeyUp.bind(this));

        // Keyups / mouseups that happen while the page is unfocused never arrive (Alt-Tab with W held, a tab
        // switch mid-drag), so drop everything held. Only the window's own blur: element blur() calls (HUD
        // buttons, the intro) reach a window listener in the capture phase only, but guard anyway.
        // These listeners live as long as the page, like keydown / keyup: one InputManager per page.
        window.addEventListener('blur', e => { if (e.target === window) this.releaseAll(); });
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.releaseAll(); });
    }

    private onMouseDown(e: MouseEvent) {
        this.padInUse = false;
        // A tap's compatibility mousedown (touch browsers fire one after touchend): the touch already counted
        if (this.touchState.active || performance.now() - this.lastTouchEndAt <= TOUCH_MOUSE_GRACE_MS) return;
        this.lastDevice = 'keyboard';
        if (!isSteeringButton(e.button)) return;
        this.pointer.kind = 'mouse';
        this.pointer.isDown = true;
        this.pointer.justReleased = false;
        this.updatePointerScreen(e);
    }

    private onMouseUp(e: MouseEvent) {
        // Only end a press that began on the canvas: a stray mouseup (press started on a DOM overlay)
        // must not fake a pointer release, which can stop the player
        // (and only the primary button's release: a right click during a left drag must not end it)
        if (!this.pointer.isDown || !isSteeringButton(e.button)) return;
        this.pointer.isDown = false;
        this.pointer.justReleased = true;
        this.updatePointerScreen(e);
    }

    private onMouseMove(e: MouseEvent) {
        if (!this.touchState.active) {
            this.updatePointerScreen(e);
            // Touch browsers fire one compatibility mousemove after a tap; it must not turn the finger into a hover
            if (performance.now() - this.lastTouchEndAt > TOUCH_MOUSE_GRACE_MS) {
                this.pointer.kind = 'mouse';
                this.pointer.hovering = true;
            }
        }
    }

    private updatePointerScreen(e: MouseEvent) {
        this.pointer.screen = { x: e.clientX, y: e.clientY };
    }

    private onWheel(e: WheelEvent) {
        e.preventDefault(); // Also swallows trackpad pinch (ctrlKey wheel) so the page doesn't zoom
        const Z = Config.Camera.Zoom;
        const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1; // lines / pages -> px
        const dy = Math.max(-Z.wheelMaxDelta, Math.min(Z.wheelMaxDelta, e.deltaY * unit));
        this.zoomImpulse -= dy * Z.wheelSensitivity; // Scroll up (negative deltaY) = zoom in
    }

    private touchDistance(e: TouchEvent): number {
        const a = e.touches[0], b = e.touches[1];
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    }

    /** Two or more fingers down: cancel single-finger state silently (no release, swipe or tap). */
    private beginPinch(e: TouchEvent) {
        this.pinching = true;
        this.suppressUntilAllUp = true;
        this.lastPinchDist = this.touchDistance(e);
        this.pointer.isDown = false;
        this.pointer.justReleased = false;
        this.touchState.active = false;
        this.touchState.history = [];
        this.touchState.lastSwipeTime = 0;
        this.touchState.lastSwipeSpeedPixelsPerSecond = 0;
        this.touchState.lastSwipeDirection = { x: 0, y: 0 };
        this.lastTapTime = 0;
        this.doubleTapped = false;
    }

    private onTouchStart(e: TouchEvent) {
        this.padInUse = false;
        this.lastDevice = 'touch';
        this.activeTouches = e.touches.length;
        if (e.touches.length >= 2) {
            this.beginPinch(e);
            return;
        }
        if (this.suppressUntilAllUp) return;

        this.touchState.active = true;

        const touch = e.touches[0];
        this.pointer.isDown = true;
        this.pointer.justReleased = false;
        this.pointer.kind = 'touch';
        this.pointer.hovering = false;
        this.pointer.screen = { x: touch.clientX, y: touch.clientY };

        const now = performance.now();
        this.touchState.startTime = now;
        this.touchState.startPos = { x: touch.clientX, y: touch.clientY };
        this.touchState.lastPos = { x: touch.clientX, y: touch.clientY };
        this.touchState.history = [{ x: touch.clientX, y: touch.clientY, time: now }];
        this.touchState.lastSwipeTime = 0;
        this.touchState.lastSwipeSpeedPixelsPerSecond = 0;
        this.touchState.lastSwipeDirection = { x: 0, y: 0 };
    }

    private onTouchEnd(e: TouchEvent) {
        this.activeTouches = e.touches.length;
        this.lastTouchEndAt = performance.now();
        if (this.suppressUntilAllUp) {
            this.pinching = e.touches.length >= 2;
            if (this.pinching) this.lastPinchDist = this.touchDistance(e); // Re-baseline on finger set change
            if (e.touches.length === 0) this.suppressUntilAllUp = false;
            return;
        }

        this.pointer.isDown = false;
        this.pointer.justReleased = true;
        this.touchState.active = false;
        this.readFlick();

        // Only a short, non-swipe touch counts as a tap
        const dx = this.touchState.lastPos.x - this.touchState.startPos.x;
        const dy = this.touchState.lastPos.y - this.touchState.startPos.y;
        const isTap = Math.hypot(dx, dy) < Config.Movement.Gesture.tapMaxDistancePx
            && this.touchState.lastSwipeTime === 0;
        if (!isTap) {
            this.lastTapTime = 0;
            return;
        }

        const now = performance.now();
        if (now - this.lastTapTime <= Config.Movement.Gesture.doubleTapMaxIntervalMs) {
            this.doubleTapped = true;
        }
        this.lastTapTime = now;
    }

    /**
     * A short touch is one flick (#253): its whole start-to-lift vector gives the direction, so the ball goes the way
     * the finger flicked, not toward where it was. Takes the faster of its average and a release-window swipe's speed.
     * A long touch keeps the release-window reading from `onTouchMove`.
     */
    private readFlick() {
        const now = performance.now();
        const flick = GestureRecognizer.detectFlick(
            { ...this.touchState.startPos, time: this.touchState.startTime },
            { ...this.touchState.lastPos, time: now },
            Config.Movement.Gesture.Flick
        );
        if (!flick) return;
        const recentSwipe = this.touchState.lastSwipeTime > 0
            && now - this.touchState.lastSwipeTime < Config.Movement.Gesture.swipeReleaseWindowInMs;
        this.touchState.lastSwipeTime = now;
        this.touchState.lastSwipeSpeedPixelsPerSecond = recentSwipe
            ? Math.max(flick.speedPixelsPerSecond, this.touchState.lastSwipeSpeedPixelsPerSecond)
            : flick.speedPixelsPerSecond;
        this.touchState.lastSwipeDirection = flick.direction;
    }

    private onTouchMove(e: TouchEvent) {
        if (this.suppressUntilAllUp) {
            e.preventDefault();
            if (this.pinching && e.touches.length >= 2) {
                const d = this.touchDistance(e);
                if (this.lastPinchDist > 0 && d > 0) {
                    this.zoomImpulse += Math.log(d / this.lastPinchDist) * Config.Camera.Zoom.pinchSensitivity;
                }
                this.lastPinchDist = d;
            }
            return;
        }
        if (!this.touchState.active) return;
        const touch = e.touches[0];
        const now = performance.now();

        // Maintain sliding history window
        this.touchState.history.push({ x: touch.clientX, y: touch.clientY, time: now });
        this.touchState.history = this.touchState.history.filter(
            pt => now - pt.time <= Config.Movement.Gesture.swipeReleaseWindowInMs
        );

        // Detect swipe
        const swipe = GestureRecognizer.detectSwipe(
            this.touchState.history,
            Config.Movement.Gesture.minSwipeDistance,
            Config.Movement.Gesture.swipeSpeedPixelsPerSecondThreshold
        );
        if (swipe) {
            this.touchState.lastSwipeTime = swipe.time;
            this.touchState.lastSwipeSpeedPixelsPerSecond = swipe.speedPixelsPerSecond;
            this.touchState.lastSwipeDirection = swipe.direction;
        }

        this.touchState.lastPos = { x: touch.clientX, y: touch.clientY };
        this.pointer.screen = { x: touch.clientX, y: touch.clientY };
    }

    private onKeyDown(e: KeyboardEvent) {
        this.padInUse = false;
        this.lastDevice = 'keyboard';
        pressKey(this.keysState.keys, this.keyByCode, e.key, e.code);
    }

    // By physical key: the keyup's `e.key` can differ from the keydown's (Shift or Caps Lock changed in between)
    private onKeyUp(e: KeyboardEvent) {
        releaseKey(this.keysState.keys, this.keyByCode, e.key, e.code);
    }

    /** Call at the start of each frame (before reading input). Diffs button state against the previous poll. */
    public pollGamepad() {
        const pads = navigator.getGamepads?.() ?? [];
        const pad = Array.from(pads).find(p => p && p.connected) ?? null;
        if (!pad) {
            this.pad = null;
            this.gamepadState = { connected: false, leftStick: { x: 0, y: 0 }, isDown: [], justPressed: [], buttonValues: [] };
            this.padEdges.update(null);
            this.snapBack.reset(performance.now());
            return;
        }

        const isDown = pad.buttons.map(b => b.pressed);
        const justPressed = this.padEdges.update(isDown);
        const buttonValues = pad.buttons.map(b => b.value);

        // Radial deadzone, rescaled so output is smooth from 0 at the edge of the deadzone
        const rx = pad.axes[0] ?? 0;
        const ry = pad.axes[1] ?? 0;
        const mag = Math.hypot(rx, ry);
        const dz = Config.Movement.Gamepad.stickDeadzone;
        let leftStick = { x: 0, y: 0 };
        const suppressed = this.snapBack.suppress(rx, ry, dz, performance.now()); // Every poll, deadzone or not
        if (mag > dz && !suppressed) {
            const scaled = Math.min(1, (mag - dz) / (1 - dz));
            leftStick = { x: (rx / mag) * scaled, y: (ry / mag) * scaled };
        }

        this.gamepadState = { connected: true, leftStick, isDown, justPressed, buttonValues };
        if (mag > dz || isDown.some(Boolean)) this.padInUse = true;
        this.pad = pad;
    }

    /**
     * Gamepad haptics (#143): a short dual-rumble for a game event, only while the pad is the device in use (a key,
     * mouse or touch press hands it back) and only where the browser exposes `vibrationActuator`; elsewhere nothing.
     */
    public rumble(event: HapticEvent) {
        if (!this.padInUse || !this.gamepadState.connected) return;
        const actuator = rumbleActuator(this.pad);
        if (!actuator) return;
        try {
            actuator.playEffect('dual-rumble', sanitizeRumble(Config.GameFeel.Haptics[event])).catch(() => {});
        } catch {
            // A pad that refuses the effect stays silent
        }
    }

    // Call once per frame to reset "just pressed / released" flags
    public update() {
        this.pointer.justReleased = false;
        this.doubleTapped = false;
        this.zoomImpulse = 0;

        this.keysState.keys.forEach((keyState) => {
            keyState.justPressed = false;
            keyState.justReleased = false;
        });
    }

    /**
     * Drops buffered pointer/touch/tap state and pending edge flags. Called when input unlocks
     * after a transition so nothing queued during it (or a still-held pointer) acts on the new level.
     * Held keys and the gamepad stick are live state and are intentionally left alone (releaseAll() also drops keys).
     */
    public clearState() {
        this.pointer.isDown = false;
        this.pointer.justReleased = false;
        this.pointer.hovering = false; // The next mousemove brings the follow scheme back
        this.touchState.active = false;
        this.touchState.history = [];
        this.touchState.lastSwipeTime = 0;
        this.touchState.lastSwipeSpeedPixelsPerSecond = 0;
        this.touchState.lastSwipeDirection = { x: 0, y: 0 };
        this.lastTapTime = 0;
        this.doubleTapped = false;
        this.pinching = false;
        this.suppressUntilAllUp = this.activeTouches > 0; // A finger held through the lock stays ignored
        this.snapBack.reset(performance.now());
        this.update();
    }

    /**
     * Focus lost (window blur, hidden tab): clearState() plus held keys, whose keyups will never arrive.
     * Touch counting is untouched, so a finger still down stays ignored until all fingers lift (clearState).
     */
    private releaseAll() {
        this.keysState.keys.clear();
        this.keyByCode.clear();
        this.clearState();
    }

    public getPointerState(): PointerState { return { ...this.pointer }; }
    public getTouchState(): TouchState { return { ...this.touchState }; }
    public getKeysState(): KeysState { return { ...this.keysState }; }
    /** The device the player is using now (the onboarding pulse prompt names its control, #256). */
    public inputDevice(): InputDevice {
        return this.padInUse && this.gamepadState.connected ? 'pad' : this.lastDevice;
    }

    /** Whose button labels the pad in use wears (`padFamilyOf` its id); Xbox with no pad. */
    public padFamily(): PadFamily {
        return padFamilyOf(this.pad?.id ?? '');
    }

    public getGamepadState(): GamepadState { return { ...this.gamepadState, leftStick: { ...this.gamepadState.leftStick } }; }
    public getActions(schemes?: ControlSchemes): PlayerActions {
        return resolvePlayerActions({
            pointer: this.getPointerState(),
            touchState: this.getTouchState(),
            gamepad: this.getGamepadState(),
            keys: this.keysState.keys,
            doubleTapped: this.doubleTapped,
            zoomImpulse: this.zoomImpulse,
        }, schemes);
    }
    /** True if any gamepad button went down on the latest poll (allocation-free; for audio unlock nudges). */
    public anyGamepadButtonJustPressed(): boolean { return this.gamepadState.justPressed.some(Boolean); }
}
