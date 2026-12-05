import { describe, expect, it } from 'vitest';
import type { KeyState } from './InputManager';
import { keyDown, keyUp, pressKey, releaseKey } from './KeyEdges';

describe('keyDown', () => {
    it('a fresh press is an edge', () => {
        expect(keyDown(undefined)).toEqual({ isDown: true, justPressed: true, justReleased: false });
        expect(keyDown({ isDown: false, justPressed: false, justReleased: true }).justPressed).toBe(true);
    });
    it('an OS key-repeat while held is not an edge', () => {
        expect(keyDown({ isDown: true, justPressed: false, justReleased: false }))
            .toEqual({ isDown: true, justPressed: false, justReleased: false });
        // Even if the first press has not been polled yet
        expect(keyDown({ isDown: true, justPressed: true, justReleased: false }).justPressed).toBe(false);
    });
});

describe('keyUp', () => {
    it('a normal release (press already polled) is only a release edge', () => {
        expect(keyUp({ isDown: true, justPressed: false, justReleased: false }))
            .toEqual({ isDown: false, justPressed: false, justReleased: true });
    });
    it('a tap shorter than a frame keeps its press edge (not held, but pressed)', () => {
        const afterDown = keyDown(undefined);
        expect(keyUp(afterDown)).toEqual({ isDown: false, justPressed: true, justReleased: true });
    });
    it('a release with no known press stays a plain release', () => {
        expect(keyUp(undefined)).toEqual({ isDown: false, justPressed: false, justReleased: true });
    });
});

describe('pressKey / releaseKey (a keyup releases what its physical key pressed)', () => {
    const setup = () => ({ keys: new Map<string, KeyState>(), codes: new Map<string, string>() });
    const isHeld = (keys: Map<string, KeyState>, key: string) => keys.get(key)?.isDown ?? false;
    // A pressed key whose press edge was already polled (InputManager.update clears the edges every frame)
    const poll = (keys: Map<string, KeyState>) => keys.forEach(k => { k.justPressed = false; k.justReleased = false; });

    it('Shift let go before "=": the keyup reports "=" but releases "+" (no endless zoom in)', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, '+', 'Equal');
        poll(keys);
        releaseKey(keys, codes, '=', 'Equal');
        expect(isHeld(keys, '+')).toBe(false);
        expect(keys.get('+')).toEqual({ isDown: false, justPressed: false, justReleased: true });
        expect(keys.has('=')).toBe(false);
        expect(codes.size).toBe(0);
    });

    it('Shift let go after "=": the keyup matches the press and releases "+"', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, '+', 'Equal');
        releaseKey(keys, codes, '+', 'Equal');
        expect(isHeld(keys, '+')).toBe(false);
    });

    it('Caps Lock toggled while "w" is held: the keyup reports "W" but releases "w" (no endless movement)', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, 'w', 'KeyW');
        pressKey(keys, codes, 'CapsLock', 'CapsLock');
        releaseKey(keys, codes, 'CapsLock', 'CapsLock');
        releaseKey(keys, codes, 'W', 'KeyW');
        expect(isHeld(keys, 'w')).toBe(false);
        expect(isHeld(keys, 'W')).toBe(false);
    });

    it('Shift held down while "w" is let go: "w" is released and Shift stays held', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, 'w', 'KeyW');
        pressKey(keys, codes, 'Shift', 'ShiftLeft');
        releaseKey(keys, codes, 'W', 'KeyW');
        expect(isHeld(keys, 'w')).toBe(false);
        expect(isHeld(keys, 'Shift')).toBe(true);
    });

    it('a key-repeat that reports a new key (Shift pressed mid-hold) releases the old key first', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, '=', 'Equal');
        pressKey(keys, codes, '+', 'Equal'); // OS repeat after Shift went down
        expect(isHeld(keys, '=')).toBe(false);
        expect(isHeld(keys, '+')).toBe(true);
        releaseKey(keys, codes, '=', 'Equal'); // Shift let go first again
        expect(isHeld(keys, '+')).toBe(false);
        expect(isHeld(keys, '=')).toBe(false);
    });

    it('an ordinary key-repeat stays one held press (no new edge)', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, ' ', 'Space');
        poll(keys);
        pressKey(keys, codes, ' ', 'Space');
        expect(keys.get(' ')).toEqual({ isDown: true, justPressed: false, justReleased: false });
    });

    it('a tap shorter than a frame keeps its press edge on the key that went down', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, '+', 'Equal');
        releaseKey(keys, codes, '=', 'Equal');
        expect(keys.get('+')).toEqual({ isDown: false, justPressed: true, justReleased: true });
    });

    it('an empty code (some soft keyboards) falls back to the event key both ways', () => {
        const { keys, codes } = setup();
        pressKey(keys, codes, 'a', '');
        expect(codes.size).toBe(0);
        releaseKey(keys, codes, 'a', '');
        expect(isHeld(keys, 'a')).toBe(false);
    });

    it('a keyup for a physical key never seen going down releases its own key', () => {
        const { keys, codes } = setup();
        releaseKey(keys, codes, 'x', 'KeyX');
        expect(keys.get('x')).toEqual({ isDown: false, justPressed: false, justReleased: true });
    });
});
