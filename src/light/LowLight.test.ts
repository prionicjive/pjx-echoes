import { describe, expect, it } from 'vitest';
import { createLowLight, gutterDip, lowLightLevel, stepLowLight, type LowLightFrame, type LowLightTuning } from './LowLight';

const T: LowLightTuning = {
    threshold: 2,
    gutter: { maxDip: 0.6, radiusShare: 0.3, busyness: 0.8 },
};
/** `Config.Player.lightOutRadius`: the light goes out here, so the gutter is deepest here. */
const OUT = 1;
const frame = (): LowLightFrame => ({ radiusMul: 1, alphaMul: 1 });

/** Share of `seconds` (sampled at 60 Hz) that the light spends dipped below 95% alpha. */
function dippedShare(base: number, seconds = 30): number {
    const s = createLowLight(), out = frame();
    let dipped = 0;
    const n = seconds * 60;
    for (let i = 0; i < n; i++) if (stepLowLight(s, 1 / 60, base, OUT, T, out).alphaMul < 0.95) dipped++;
    return dipped / n;
}

describe('low-light warning', () => {
    it('is 0 at or above the threshold, 1 at out, linear between', () => {
        expect(lowLightLevel(5, 2)).toBe(0);
        expect(lowLightLevel(2, 2)).toBe(0);
        expect(lowLightLevel(1, 2)).toBe(0.5);
        expect(lowLightLevel(0, 2)).toBe(1);
        expect(lowLightLevel(NaN, 2)).toBe(1);
        expect(lowLightLevel(1, 0)).toBe(0);
    });

    it('reaches 1 at the radius where the light goes out, not at 0 (#160)', () => {
        expect(lowLightLevel(2, 2, OUT)).toBe(0);
        expect(lowLightLevel(1.5, 2, OUT)).toBe(0.5);
        expect(lowLightLevel(OUT, 2, OUT)).toBe(1);
        expect(lowLightLevel(0.5, 2, OUT)).toBe(1);
        // an out radius at or above the threshold, or NaN, is ignored (linear to 0 as before)
        expect(lowLightLevel(1, 2, 2)).toBe(0.5);
        expect(lowLightLevel(1, 2, NaN)).toBe(0.5);
    });

    it('leaves a healthy light alone and rests its clocks', () => {
        const s = createLowLight(), out = frame();
        stepLowLight(s, 0.5, 1.5, OUT, T, out);
        expect(s.time).toBeGreaterThan(0);
        expect(stepLowLight(s, 1 / 60, 3, OUT, T, out)).toEqual({ radiusMul: 1, alphaMul: 1 });
        expect(s).toEqual({ time: 0 });
    });

    it('never dips past maxDip, and the radius dips less than the alpha', () => {
        const s = createLowLight(), out = frame();
        for (let i = 0; i < 3600; i++) {
            stepLowLight(s, 1 / 60, 1.05, OUT, T, out);
            expect(out.alphaMul).toBeGreaterThanOrEqual(1 - T.gutter.maxDip - 1e-9);
            expect(out.alphaMul).toBeLessThanOrEqual(1);
            expect(out.radiusMul).toBeGreaterThanOrEqual(out.alphaMul);
        }
    });

    it('gutters more often as the light nears out', () => {
        const justBelow = dippedShare(1.8), low = dippedShare(1.5), nearOut = dippedShare(1.1);
        expect(justBelow).toBeLessThan(low);
        expect(low).toBeLessThan(nearOut);
        expect(nearOut).toBeGreaterThan(0.2);
        expect(gutterDip(1.23, 0, T.gutter)).toBe(0);
    });

});
