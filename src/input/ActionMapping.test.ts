import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCHEMES, resolvePlayerActions, type ControlSchemes, type InputSnapshot } from './ActionMapping';
import { Config } from '../config/Config';
import type { KeyState } from './InputManager';

const key = (over: Partial<KeyState> = {}): KeyState => ({ isDown: false, justPressed: false, justReleased: false, ...over });

function snapshot(over: Partial<InputSnapshot> & { keysDown?: string[]; keysPressed?: string[] } = {}): InputSnapshot {
    const keys = new Map<string, KeyState>();
    for (const k of over.keysDown ?? []) keys.set(k, key({ isDown: true }));
    for (const k of over.keysPressed ?? []) keys.set(k, key({ isDown: true, justPressed: true }));
    return {
        pointer: { screen: { x: 100, y: 50 }, isDown: false, justReleased: false, kind: 'mouse', hovering: false },
        touchState: {
            active: false, startTime: 0, startPos: { x: 0, y: 0 }, lastPos: { x: 0, y: 0 }, history: [],
            lastSwipeTime: 0, lastSwipeSpeedPixelsPerSecond: 0, lastSwipeDirection: { x: 0, y: 0 },
        },
        gamepad: { connected: false, leftStick: { x: 0, y: 0 }, isDown: [], justPressed: [], buttonValues: [] },
        keys,
        doubleTapped: false,
        zoomImpulse: 0,
        ...over,
    };
}

afterEach(() => vi.restoreAllMocks());

describe('movement', () => {
    it('no input gives a null moveVector', () => {
        expect(resolvePlayerActions(snapshot()).moveVector).toBeNull();
    });
    it('WASD and arrows map to unit axes; opposing keys cancel', () => {
        expect(resolvePlayerActions(snapshot({ keysDown: ['d'] })).moveVector).toEqual({ x: 1, y: 0 });
        expect(resolvePlayerActions(snapshot({ keysDown: ['ArrowUp'] })).moveVector).toEqual({ x: 0, y: -1 });
        expect(resolvePlayerActions(snapshot({ keysDown: ['a', 'd'] })).moveVector).toBeNull();
    });
    it('diagonals are normalised to magnitude 1', () => {
        const v = resolvePlayerActions(snapshot({ keysDown: ['w', 'd'] })).moveVector!;
        expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
        expect(v.x).toBeGreaterThan(0);
        expect(v.y).toBeLessThan(0);
    });
    it('a deflected gamepad stick overrides keys; a centred stick falls through to keys', () => {
        const pad = (x: number, y: number) => ({ connected: true, leftStick: { x, y }, isDown: [], justPressed: [], buttonValues: [] });
        expect(resolvePlayerActions(snapshot({ gamepad: pad(0.3, -0.2), keysDown: ['d'] })).moveVector).toEqual({ x: 0.3, y: -0.2 });
        expect(resolvePlayerActions(snapshot({ gamepad: pad(0, 0), keysDown: ['d'] })).moveVector).toEqual({ x: 1, y: 0 });
    });
});

describe('fireLidar', () => {
    it('fires on Space press, gamepad A / Y / RB press, or double-tap only', () => {
        expect(resolvePlayerActions(snapshot()).fireLidar).toBe(false);
        expect(resolvePlayerActions(snapshot({ keysPressed: [' '] })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ keysDown: [' '] })).fireLidar).toBe(false); // held, not pressed
        expect(resolvePlayerActions(snapshot({ doubleTapped: true })).fireLidar).toBe(true);
        const padPress = (b: number) => {
            const justPressed: boolean[] = []; justPressed[b] = true;
            return { connected: true, leftStick: { x: 0, y: 0 }, isDown: [], justPressed, buttonValues: [] };
        };
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(0) })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(3) })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(5) })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(1) })).fireLidar).toBe(false);
    });
});

// ---- #142: control schemes ----------------------------------------------------------------------

const schemes = (over: Partial<ControlSchemes>): ControlSchemes => ({ ...DEFAULT_SCHEMES, ...over });
const pad = (over: { x?: number; y?: number; down?: number[]; pressed?: number[] } = {}) => {
    const isDown: boolean[] = [], justPressed: boolean[] = [];
    for (const b of over.down ?? []) isDown[b] = true;
    for (const b of over.pressed ?? []) { justPressed[b] = true; isDown[b] = true; }
    return { connected: true, leftStick: { x: over.x ?? 0, y: over.y ?? 0 }, isDown, justPressed, buttonValues: [] };
};

describe('gamepad thrust scheme', () => {
    const thrust = schemes({ padThrust: true });

    it('the stick alone only aims: no movement without A', () => {
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ x: 0.6 }) }), thrust).moveVector).toBeNull();
    });
    it('A thrusts at full force along the stick', () => {
        const v = resolvePlayerActions(snapshot({ gamepad: pad({ x: 0.3, y: -0.4, down: [0] }) }), thrust).moveVector!;
        expect(v.x).toBeCloseTo(0.6);
        expect(v.y).toBeCloseTo(-0.8);
    });
    it('A released: the stick direction steers the coast (no force), A held: no coast steering', () => {
        const c = resolvePlayerActions(snapshot({ gamepad: pad({ x: 0.3, y: -0.4 }) }), thrust).coastDirection!;
        expect(c.x).toBeCloseTo(0.6);
        expect(c.y).toBeCloseTo(-0.8);
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ x: 0.3, down: [0] }) }), thrust).coastDirection).toBeNull();
        expect(resolvePlayerActions(snapshot({ gamepad: pad() }), thrust).coastDirection).toBeNull();
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ x: 0.6 }) })).coastDirection).toBeNull(); // default scheme
    });
    it('A with the stick inside the deadzone does nothing: the ball coasts', () => {
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ down: [0] }) }), thrust).moveVector).toBeNull();
    });
    it('keys still move in the thrust scheme', () => {
        expect(resolvePlayerActions(snapshot({ gamepad: pad(), keysDown: ['d'] }), thrust).moveVector).toEqual({ x: 1, y: 0 });
    });
    it('Y and RB fire LIDAR, A does not; Space works in both schemes', () => {
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ pressed: [0] }) }), thrust).fireLidar).toBe(false);
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ pressed: [3] }) }), thrust).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ pressed: [5] }) }), thrust).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ keysPressed: [' '] }), thrust).fireLidar).toBe(true);
    });
    it('A, Y, RB and Start skip a card in both schemes; B does not', () => {
        for (const s of [DEFAULT_SCHEMES, thrust]) {
            for (const b of [0, 3, 5, 9]) expect(resolvePlayerActions(snapshot({ gamepad: pad({ pressed: [b] }) }), s).skipCard, `button ${b}`).toBe(true);
            expect(resolvePlayerActions(snapshot({ gamepad: pad({ pressed: [1] }) }), s).skipCard).toBe(false);
        }
    });
});

describe('mouse follow scheme and touch release (#142)', () => {
    const pointer = (over: Partial<InputSnapshot['pointer']>): InputSnapshot['pointer'] =>
        ({ screen: { x: 40, y: 30 }, isDown: false, justReleased: false, kind: 'mouse', hovering: true, ...over });

    it('a hovering mouse steers only in the follow scheme, flagged as a hover', () => {
        expect(resolvePlayerActions(snapshot({ pointer: pointer({}) })).attractorScreenPos).toBeNull();
        const a = resolvePlayerActions(snapshot({ pointer: pointer({}) }), schemes({ mouseFollow: true }));
        expect(a.attractorScreenPos).toEqual({ x: 40, y: 30 });
        expect(a.attractorHover).toBe(true);
    });
    it('no hover once the cursor leaves the canvas, and never for touch', () => {
        const follow = schemes({ mouseFollow: true });
        expect(resolvePlayerActions(snapshot({ pointer: pointer({ hovering: false }) }), follow).attractorScreenPos).toBeNull();
        expect(resolvePlayerActions(snapshot({ pointer: pointer({ kind: 'touch' }) }), follow).attractorScreenPos).toBeNull();
    });
    it('a held button is not a hover', () => {
        const a = resolvePlayerActions(snapshot({ pointer: pointer({ isDown: true }) }), schemes({ mouseFollow: true }));
        expect(a.attractorScreenPos).toEqual({ x: 40, y: 30 });
        expect(a.attractorHover).toBe(false);
    });
    it('FEEL-6: a touch release always coasts (no release position); the mouse keeps its stop in the existing scheme only', () => {
        const release = (kind: 'mouse' | 'touch') => snapshot({ pointer: pointer({ kind, justReleased: true }) });
        expect(resolvePlayerActions(release('touch')).pointerReleasedScreenPos).toBeNull();
        expect(resolvePlayerActions(release('mouse')).pointerReleasedScreenPos).toEqual({ x: 40, y: 30 });
        expect(resolvePlayerActions(release('mouse'), schemes({ mouseFollow: true })).pointerReleasedScreenPos).toBeNull();
    });
    it('?debug Snap off: mouse steering stops snapping; touch and pad always snap', () => {
        const noSnap = schemes({ mouseNoSnap: true });
        expect(resolvePlayerActions(snapshot({ pointer: pointer({ isDown: true }) }), noSnap).snapDirection).toBe(false);
        expect(resolvePlayerActions(snapshot({ pointer: pointer({ isDown: true, kind: 'touch' }) }), noSnap).snapDirection).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: pad({ x: 1 }) }), noSnap).snapDirection).toBe(true);
        expect(resolvePlayerActions(snapshot({ pointer: pointer({ isDown: true }) })).snapDirection).toBe(true);
    });
});

describe('pointer: attractor vs swipe vs release', () => {
    const swipeWindow = Config.Movement.Gesture.swipeReleaseWindowInMs;
    const released = (lastSwipeTime: number) => snapshot({
        pointer: { screen: { x: 100, y: 50 }, isDown: false, justReleased: true, kind: 'mouse', hovering: true },
        touchState: {
            active: false, startTime: 0, startPos: { x: 0, y: 0 }, lastPos: { x: 0, y: 0 }, history: [],
            lastSwipeTime, lastSwipeSpeedPixelsPerSecond: 500, lastSwipeDirection: { x: 0, y: -1 },
        },
    });

    it('holding the pointer yields a copy of the screen position as the attractor', () => {
        const snap = snapshot({ pointer: { screen: { x: 7, y: 9 }, isDown: true, justReleased: false, kind: 'mouse', hovering: true } });
        const a = resolvePlayerActions(snap);
        expect(a.attractorScreenPos).toEqual({ x: 7, y: 9 });
        expect(a.attractorScreenPos).not.toBe(snap.pointer.screen);
        expect(a.swipeVelocityPx).toBeNull();
    });
    it('release inside the swipe window yields swipe velocity and no release position', () => {
        vi.spyOn(performance, 'now').mockReturnValue(10_000);
        const a = resolvePlayerActions(released(10_000 - swipeWindow + 10));
        expect(a.swipeVelocityPx).toEqual({ x: 0, y: -500 });
        expect(a.pointerReleasedScreenPos).toBeNull();
    });
    it('release outside the window (or with no swipe) yields a plain release', () => {
        vi.spyOn(performance, 'now').mockReturnValue(10_000);
        for (const t of [10_000 - swipeWindow - 10, 0]) {
            const a = resolvePlayerActions(released(t));
            expect(a.swipeVelocityPx).toBeNull();
            expect(a.pointerReleasedScreenPos).toEqual({ x: 100, y: 50 });
        }
    });
    it('no release event means neither', () => {
        const a = resolvePlayerActions(snapshot());
        expect(a.swipeVelocityPx).toBeNull();
        expect(a.pointerReleasedScreenPos).toBeNull();
    });
});

describe('other actions', () => {
    it('toggleMute, zoomReset follow their key presses', () => {
        const a = resolvePlayerActions(snapshot({ keysPressed: ['M', '0'] }));
        expect(a.toggleMute && a.zoomReset).toBe(true);
        const b = resolvePlayerActions(snapshot());
        expect(b.toggleMute || b.zoomReset).toBe(false);
    });
    it('pause fires on an Escape or gamepad Start press only, never while held', () => {
        const padState = (over: { justPressed?: boolean[]; isDown?: boolean[] }) =>
            ({ connected: true, leftStick: { x: 0, y: 0 }, isDown: [], justPressed: [], buttonValues: [], ...over });
        const start = (flags: Record<number, boolean>) => {
            const arr: boolean[] = [];
            for (const [i, v] of Object.entries(flags)) arr[Number(i)] = v;
            return arr;
        };
        expect(resolvePlayerActions(snapshot()).pause).toBe(false);
        expect(resolvePlayerActions(snapshot({ keysPressed: ['Escape'] })).pause).toBe(true);
        expect(resolvePlayerActions(snapshot({ keysDown: ['Escape'] })).pause).toBe(false); // held (key repeat)
        expect(resolvePlayerActions(snapshot({ gamepad: padState({ justPressed: start({ 9: true }) }) })).pause).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: padState({ isDown: start({ 9: true }) }) })).pause).toBe(false); // held
        // B and the other face buttons never pause
        expect(resolvePlayerActions(snapshot({ gamepad: padState({ justPressed: start({ 1: true }) }) })).pause).toBe(false);
    });
    it('zoomRate is signed, summed across devices, and clamped to -1..1', () => {
        expect(resolvePlayerActions(snapshot({ keysDown: ['='] })).zoomRate).toBe(1);
        expect(resolvePlayerActions(snapshot({ keysDown: ['-'] })).zoomRate).toBe(-1);
        expect(resolvePlayerActions(snapshot({ keysDown: ['=', '-'] })).zoomRate).toBe(0);
        const buttonValues: number[] = []; buttonValues[7] = 1;
        const isDown: boolean[] = []; isDown[12] = true;
        const pad = { connected: true, leftStick: { x: 0, y: 0 }, isDown, justPressed: [], buttonValues };
        expect(resolvePlayerActions(snapshot({ gamepad: pad, keysDown: ['='] })).zoomRate).toBe(1);
        const half: number[] = []; half[6] = 0.4;
        expect(resolvePlayerActions(snapshot({ gamepad: { ...pad, isDown: [], buttonValues: half } })).zoomRate).toBeCloseTo(-0.4);
    });
    it('passes the zoom impulse through', () => {
        expect(resolvePlayerActions(snapshot({ zoomImpulse: 0.25 })).zoomImpulse).toBe(0.25);
    });
});
