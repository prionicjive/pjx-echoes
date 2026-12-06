import { describe, expect, it } from 'vitest';
import { LIGHT_OUT_RADIUS, fadeRadius, lightIsOut, scaleDrawnRadius } from './LightHealth';

describe('fadeRadius', () => {
    it('lowers the base radius and clamps at 0', () => {
        expect(fadeRadius(7, 0.5)).toBe(6.5);
        expect(fadeRadius(0.2, 0.5)).toBe(0);
        expect(fadeRadius(0, 0.1)).toBe(0);
    });

    it('ignores a non-positive or NaN delta', () => {
        expect(fadeRadius(7, 0)).toBe(7);
        expect(fadeRadius(7, -1)).toBe(7);
        expect(fadeRadius(7, NaN)).toBe(7);
    });
});

describe('scaleDrawnRadius', () => {
    it('keeps the drawn radius at the same ratio to the base', () => {
        expect(scaleDrawnRadius(6.2, 7, 3.5)).toBeCloseTo(3.1, 12);
        expect(scaleDrawnRadius(7, 7, 7)).toBe(7);
    });

    it('is 0 (never NaN, Infinity or negative) when either base is 0 or less', () => {
        for (const [drawn, before, after] of [[6, 0, 3], [6, 7, 0], [6, -1, 3], [6, 7, -2], [6, NaN, 3], [6, 7, NaN], [0, 7, 3], [-1, 7, 3]]) {
            const r = scaleDrawnRadius(drawn, before, after);
            expect(r, `${drawn} ${before} ${after}`).toBe(0);
        }
    });
});

describe('lightIsOut', () => {
    it('is out at 0, float residue, NaN and negatives; not out above the threshold', () => {
        for (const base of [0, 4e-13, LIGHT_OUT_RADIUS, NaN, -1]) expect(lightIsOut(base), String(base)).toBe(true);
        for (const base of [0.5, 2, 7]) expect(lightIsOut(base), String(base)).toBe(false);
    });
});

describe('a light faded and hit like the game does', () => {
    const STEP = 1 / 60;

    it('a fresh 7 m light fades out after about 140 s at 0.05 m/s, drawn radius with it', () => {
        let base = 7;
        let drawn = 6.2; // spawn jitter
        let steps = 0;
        while (!lightIsOut(base) && steps < 20000) {
            const next = fadeRadius(base, 0.05 * STEP);
            drawn = scaleDrawnRadius(drawn, base, next);
            base = next;
            steps++;
        }
        expect(Math.abs(steps - 8400)).toBeLessThanOrEqual(12);
        expect(drawn).toBeLessThan(0.01);
        expect(Number.isFinite(drawn)).toBe(true);
    });

    it('three 2 m hits leave a sliver; the fade then puts it out', () => {
        let base = 7;
        for (let i = 0; i < 3; i++) base = Math.max(base - 2, 0);
        expect(lightIsOut(base)).toBe(false);
        for (let i = 0; i < 60 * 25; i++) base = fadeRadius(base, 0.05 * STEP);
        expect(lightIsOut(base)).toBe(true);
    });
});
