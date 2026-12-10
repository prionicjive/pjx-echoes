import { describe, expect, it } from 'vitest';
import { grainWeight, makeNoiseBytes, NOISE_SIZE, noiseShift } from './CrtNoise.ts';

describe('CRT noise texture (#150)', () => {
    it('is deterministic and roughly uniform', () => {
        const a = makeNoiseBytes();
        expect(a.length).toBe(NOISE_SIZE * NOISE_SIZE);
        expect(makeNoiseBytes()).toEqual(a);
        const mean = a.reduce((s, v) => s + v, 0) / a.length;
        expect(mean).toBeGreaterThan(120);
        expect(mean).toBeLessThan(135);
        expect(new Set(a).size).toBeGreaterThan(250);
    });

    it('shifts by whole texels inside the tile', () => {
        const out = new Float32Array(2);
        for (const seed of [0, 0.25, 0.5, 0.999999]) {
            noiseShift(seed, out);
            expect(Number.isInteger(out[0]) && Number.isInteger(out[1])).toBe(true);
            expect(out[0]).toBeGreaterThanOrEqual(0);
            expect(out[1]).toBeLessThan(NOISE_SIZE);
        }
    });
});

describe('grainWeight (JUICE-6)', () => {
    it('black gets no grain, lit gradients all of it, smooth between', () => {
        expect(grainWeight(0)).toBe(0);
        expect(grainWeight(0.02)).toBe(0);
        expect(grainWeight(0.35)).toBe(1);
        expect(grainWeight(1)).toBe(1);
        expect(grainWeight(0.185)).toBeCloseTo(0.5);
    });
});
