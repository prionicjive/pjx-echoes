import { describe, expect, it } from 'vitest';
import { LIGHT_OUT_RADIUS, fadeRadius, lightIsOut, scaleDrawnRadius, stungRadius, type StingRule } from './LightHealth';

/** `Config.Player`'s values (pinned in configInvariants.test.ts). */
const RULE: StingRule = { stingsToFadeOut: 3, lightRadiusDecrement: 2, stingFloorRadius: 1.5 };
/** `Config.Player.lightOutRadius`: the orb (0.48 m) plus a margin, so the run ends while the light still reads. */
const OUT = 1;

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
    it('is out at or below the out radius, at 0, NaN and negatives; not out above it', () => {
        for (const base of [OUT, 0.99, 0.5, 0, NaN, -1]) expect(lightIsOut(base, OUT), String(base)).toBe(true);
        for (const base of [1.0001, 2, 7]) expect(lightIsOut(base, OUT), String(base)).toBe(false);
    });

    it('never takes a threshold below LIGHT_OUT_RADIUS, so float residue is out even with 0 or NaN', () => {
        for (const out of [0, -1, NaN]) {
            for (const base of [0, 4e-13, LIGHT_OUT_RADIUS]) expect(lightIsOut(base, out), `${base} ${out}`).toBe(true);
            expect(lightIsOut(0.5, out)).toBe(false);
        }
    });
});

describe('a light faded and hit like the game does', () => {
    const STEP = 1 / 60;

    it('a fresh 7 m light goes out after about 120 s at 0.05 m/s, while its drawn radius still reads (#160)', () => {
        let base = 7;
        let drawn = 6.2; // spawn jitter
        let steps = 0;
        while (!lightIsOut(base, OUT) && steps < 20000) {
            const next = fadeRadius(base, 0.05 * STEP);
            drawn = scaleDrawnRadius(drawn, base, next);
            base = next;
            steps++;
        }
        expect(Math.abs(steps - 7200)).toBeLessThanOrEqual(12);
        // the drawn radius kept the spawn jitter's ratio: still well past the 0.48 m orb when the run ends
        expect(drawn).toBeCloseTo(OUT * (6.2 / 7), 2);
        expect(Number.isFinite(drawn)).toBe(true);
    });

    it('two 2 m stings leave a fresh light at 3 m; the fade then puts it out', () => {
        let base = 7;
        for (let sting = 1; sting <= 2; sting++) base = stungRadius(base, sting, RULE);
        expect(base).toBe(3);
        for (let i = 0; i < 60 * 39; i++) base = fadeRadius(base, 0.05 * STEP);
        expect(lightIsOut(base, OUT)).toBe(false);
        for (let i = 0; i < 60 * 2; i++) base = fadeRadius(base, 0.05 * STEP);
        expect(lightIsOut(base, OUT)).toBe(true);
    });
});

describe('stungRadius: the third sting always puts the light out', () => {
    it.each([1.2, 1.5, 3, 7, 13.4, 20])('a %s m light survives two stings and goes out on the third', (start) => {
        let base = start;
        for (let sting = 1; sting <= 2; sting++) {
            base = stungRadius(base, sting, RULE);
            expect(lightIsOut(base, OUT)).toBe(false);
        }
        expect(lightIsOut(stungRadius(base, 3, RULE), OUT)).toBe(true);
    });

    it('an earlier sting costs 2 m, stops at the floor, and never raises a faded light', () => {
        expect(stungRadius(7, 1, RULE)).toBe(5);
        expect(stungRadius(2.5, 1, RULE)).toBe(1.5);
        expect(stungRadius(0.4, 2, RULE)).toBe(0.4);
    });

    it('a sting past the third is still out', () => {
        expect(stungRadius(20, 4, RULE)).toBe(0);
    });
});
