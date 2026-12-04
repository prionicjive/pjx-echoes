import { describe, expect, it } from 'vitest';
import { keyDown, keyUp } from './KeyEdges';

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
