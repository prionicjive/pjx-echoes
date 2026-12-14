import { describe, expect, it } from 'vitest';
import { GameFeelConfig } from '../config/GameFeelConfig';
import { createLightDrain, drainTarget, stepLightDrain, stingLightDrain, type LightDrainFrame } from './LightDrain';

const tuning = GameFeelConfig.LightDrain;
const OUT = 1;
const frame = (): LightDrainFrame => ({ saturation: 0, darken: 0 });

describe('drainTarget (#255)', () => {
    it('is 0 for a healthy light, 1 at out, rising steeply near out', () => {
        expect(drainTarget(7, OUT, tuning.startRadius)).toBe(0);
        expect(drainTarget(tuning.startRadius, OUT, tuning.startRadius)).toBe(0);
        expect(drainTarget(OUT, OUT, tuning.startRadius)).toBe(1);
        expect(drainTarget(0, OUT, tuning.startRadius)).toBe(1);
        expect(drainTarget(NaN, OUT, tuning.startRadius)).toBe(1);
        const mid = drainTarget((tuning.startRadius + OUT) / 2, OUT, tuning.startRadius);
        expect(mid).toBeCloseTo(0.5);
        expect(drainTarget(1.5, OUT, tuning.startRadius)).toBeGreaterThan(mid);
    });

    it('starts only after two stings from a fresh 7 m light (each costs 2 m)', () => {
        expect(drainTarget(5, OUT, tuning.startRadius)).toBe(0);
        expect(drainTarget(3, OUT, tuning.startRadius)).toBeGreaterThan(0);
    });
});

describe('stepLightDrain (#255)', () => {
    it('eases toward the target instead of popping', () => {
        const s = createLightDrain();
        const first = stepLightDrain(s, 1 / 60, OUT, OUT, tuning, frame()).saturation;
        expect(first).toBeGreaterThan(0);
        expect(first).toBeLessThan(0.1);
        for (let i = 0; i < 600; i++) stepLightDrain(s, 1 / 60, OUT, OUT, tuning, frame());
        const out = stepLightDrain(s, 1 / 60, OUT, OUT, tuning, frame());
        expect(out.saturation).toBeCloseTo(tuning.saturationLoss, 3);
        expect(out.darken).toBeCloseTo(tuning.darken, 3);
    });

    it('a sting kicks a healthy light for a moment, then lets go', () => {
        const s = createLightDrain();
        stingLightDrain(s, tuning);
        const hit = stepLightDrain(s, 1 / 60, 5, OUT, tuning, frame());
        expect(hit.saturation).toBeGreaterThan(0.4);
        for (let i = 0; i < 60; i++) stepLightDrain(s, 1 / 60, 5, OUT, tuning, frame());
        expect(stepLightDrain(s, 1 / 60, 5, OUT, tuning, frame()).saturation).toBe(0);
    });

    it('never goes past full drain, and leaves the state alone for a bad dt', () => {
        const s = { level: 1, kick: 1 };
        expect(stepLightDrain(s, NaN, OUT, OUT, tuning, frame()).saturation).toBe(tuning.saturationLoss);
        expect(s).toEqual({ level: 1, kick: 1 });
    });
});
