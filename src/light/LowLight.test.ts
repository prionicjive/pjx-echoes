import { describe, expect, it } from 'vitest';
import { createLowLight, gutterDip, lowLightLevel, stepLowLight, type LowLightFrame, type LowLightTuning } from './LowLight';

const T: LowLightTuning = {
    threshold: 2,
    gutter: { maxDip: 0.6, radiusShare: 0.3, busyness: 0.8 },
    pulse: { minHz: 0.6, maxHz: 1.6, maxAlpha: 0.5 },
};
const frame = (): LowLightFrame => ({ radiusMul: 1, alphaMul: 1, edgeAlpha: 0 });

/** Share of `seconds` (sampled at 60 Hz) that the light spends dipped below 95% alpha. */
function dippedShare(base: number, seconds = 30): number {
    const s = createLowLight(), out = frame();
    let dipped = 0;
    const n = seconds * 60;
    for (let i = 0; i < n; i++) if (stepLowLight(s, 1 / 60, base, T, out).alphaMul < 0.95) dipped++;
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

    it('leaves a healthy light alone and rests its clocks', () => {
        const s = createLowLight(), out = frame();
        stepLowLight(s, 0.5, 1, T, out);
        expect(s.time).toBeGreaterThan(0);
        expect(stepLowLight(s, 1 / 60, 3, T, out)).toEqual({ radiusMul: 1, alphaMul: 1, edgeAlpha: 0 });
        expect(s).toEqual({ time: 0, phase: 0 });
    });

    it('never dips past maxDip, and the radius dips less than the alpha', () => {
        const s = createLowLight(), out = frame();
        for (let i = 0; i < 3600; i++) {
            stepLowLight(s, 1 / 60, 0.05, T, out);
            expect(out.alphaMul).toBeGreaterThanOrEqual(1 - T.gutter.maxDip - 1e-9);
            expect(out.alphaMul).toBeLessThanOrEqual(1);
            expect(out.radiusMul).toBeGreaterThanOrEqual(out.alphaMul);
            expect(out.edgeAlpha).toBeGreaterThanOrEqual(0);
            expect(out.edgeAlpha).toBeLessThanOrEqual(T.pulse.maxAlpha);
        }
    });

    it('gutters more often as the light nears out', () => {
        const justBelow = dippedShare(1.8), low = dippedShare(1), nearOut = dippedShare(0.2);
        expect(justBelow).toBeLessThan(low);
        expect(low).toBeLessThan(nearOut);
        expect(nearOut).toBeGreaterThan(0.2);
        expect(gutterDip(1.23, 0, T.gutter)).toBe(0);
    });

    it('pulses the edges brighter and quicker as the light nears out', () => {
        const peakAndCycles = (base: number) => {
            const s = createLowLight(), out = frame();
            let peak = 0, wraps = 0, last = 0;
            for (let i = 0; i < 600; i++) {
                stepLowLight(s, 1 / 60, base, T, out);
                peak = Math.max(peak, out.edgeAlpha);
                if (s.phase < last) wraps++;
                last = s.phase;
            }
            return { peak, wraps };
        };
        const mid = peakAndCycles(1), near = peakAndCycles(0.1);
        expect(near.peak).toBeGreaterThan(mid.peak);
        expect(near.wraps).toBeGreaterThan(mid.wraps);
        expect(near.peak).toBeCloseTo(T.pulse.maxAlpha * 0.95 * 0.95, 2);
    });
});
