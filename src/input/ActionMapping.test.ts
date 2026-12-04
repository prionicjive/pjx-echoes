import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolvePlayerActions, type InputSnapshot } from './ActionMapping';
import { Config } from '../config/Config';
import type { KeyState } from './InputManager';

const key = (over: Partial<KeyState> = {}): KeyState => ({ isDown: false, justPressed: false, justReleased: false, ...over });

function snapshot(over: Partial<InputSnapshot> & { keysDown?: string[]; keysPressed?: string[] } = {}): InputSnapshot {
    const keys = new Map<string, KeyState>();
    for (const k of over.keysDown ?? []) keys.set(k, key({ isDown: true }));
    for (const k of over.keysPressed ?? []) keys.set(k, key({ isDown: true, justPressed: true }));
    return {
        pointer: { screen: { x: 100, y: 50 }, isDown: false, justReleased: false },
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
    it('fires on Space press, gamepad A / RB press, or double-tap only', () => {
        expect(resolvePlayerActions(snapshot()).fireLidar).toBe(false);
        expect(resolvePlayerActions(snapshot({ keysPressed: [' '] })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ keysDown: [' '] })).fireLidar).toBe(false); // held, not pressed
        expect(resolvePlayerActions(snapshot({ doubleTapped: true })).fireLidar).toBe(true);
        const padPress = (b: number) => {
            const justPressed: boolean[] = []; justPressed[b] = true;
            return { connected: true, leftStick: { x: 0, y: 0 }, isDown: [], justPressed, buttonValues: [] };
        };
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(0) })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(5) })).fireLidar).toBe(true);
        expect(resolvePlayerActions(snapshot({ gamepad: padPress(1) })).fireLidar).toBe(false);
    });
});

describe('pointer: attractor vs swipe vs release', () => {
    const swipeWindow = Config.Movement.Gesture.swipeReleaseWindowInMs;
    const released = (lastSwipeTime: number) => snapshot({
        pointer: { screen: { x: 100, y: 50 }, isDown: false, justReleased: true },
        touchState: {
            active: false, startTime: 0, startPos: { x: 0, y: 0 }, lastPos: { x: 0, y: 0 }, history: [],
            lastSwipeTime, lastSwipeSpeedPixelsPerSecond: 500, lastSwipeDirection: { x: 0, y: -1 },
        },
    });

    it('holding the pointer yields a copy of the screen position as the attractor', () => {
        const snap = snapshot({ pointer: { screen: { x: 7, y: 9 }, isDown: true, justReleased: false } });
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
    it('cycleSkin, toggleMute, zoomReset follow their key presses', () => {
        const a = resolvePlayerActions(snapshot({ keysPressed: ['k', 'M', '0'] }));
        expect(a.cycleSkin && a.toggleMute && a.zoomReset).toBe(true);
        const b = resolvePlayerActions(snapshot());
        expect(b.cycleSkin || b.toggleMute || b.zoomReset).toBe(false);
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
