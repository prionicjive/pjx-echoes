import { describe, expect, it } from 'vitest';
import { StalkerConfig } from '../config/StalkerConfig';
import { breath, createGlow, glowBand, glowPhaseFor, stepGlow, type GlowTuning } from './StalkerGlow';

const G: GlowTuning = StalkerConfig.glow;
const STEP = 1 / 60;

describe('breath', () => {
    it('stays within 0..1 and reaches both ends', () => {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i <= 1000; i++) {
            const b = breath((i / 1000) * Math.PI * 2);
            lo = Math.min(lo, b);
            hi = Math.max(hi, b);
        }
        expect(lo).toBeGreaterThanOrEqual(0);
        expect(hi).toBeLessThanOrEqual(1);
        expect(lo).toBeLessThan(0.01);
        expect(hi).toBeGreaterThan(0.99);
    });

    it('is uneven: the rise and the fall take different times', () => {
        // Phase of the top and the bottom of one breath
        let top = 0, bottom = 0, hi = -1, lo = 2;
        for (let i = 0; i < 2000; i++) {
            const p = (i / 2000) * Math.PI * 2;
            const b = breath(p);
            if (b > hi) { hi = b; top = p; }
            if (b < lo) { lo = b; bottom = p; }
        }
        const fall = (bottom - top + Math.PI * 2) % (Math.PI * 2);
        const rise = Math.PI * 2 - fall;
        expect(Math.abs(rise - fall)).toBeGreaterThan(0.3);
    });
});

describe('glowBand', () => {
    it('hunting and searching glow brighter than idling (wandering) or backing off', () => {
        expect(glowBand('hunt', G)).toBe(G.hunt);
        expect(glowBand('search', G)).toBe(G.hunt);
        for (const mode of ['idle', 'retreat'] as const) expect(glowBand(mode, G)).toBe(G.calm);
        expect(G.hunt.min).toBeGreaterThan(G.calm.max);
        expect(G.hunt.tempo).toBeGreaterThan(G.calm.tempo);
    });
});

describe('stepGlow', () => {
    it('breathes within the calm band while it idles (wandering), about every 2.5 s', () => {
        const g = createGlow(0, G);
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 60 * 5; i++) {
            stepGlow(g, 'idle', STEP, G);
            lo = Math.min(lo, g.alpha);
            hi = Math.max(hi, g.alpha);
            expect(g.scale).toBeGreaterThanOrEqual(1);
            expect(g.scale).toBeLessThanOrEqual(G.swell + 1e-9);
        }
        expect(lo).toBeCloseTo(G.calm.min, 2);
        expect(hi).toBeCloseTo(G.calm.max, 2);
    });

    it('eases up to the hunt band instead of jumping, then breathes in it', () => {
        const g = createGlow(0, G);
        stepGlow(g, 'hunt', STEP, G);
        expect(g.max).toBeLessThan(G.hunt.max);
        for (let i = 0; i < 60 * 3; i++) stepGlow(g, 'hunt', STEP, G);
        expect(g.min).toBeCloseTo(G.hunt.min, 3);
        expect(g.max).toBeCloseTo(G.hunt.max, 3);
        expect(g.alpha).toBeGreaterThanOrEqual(G.hunt.min - 1e-6);
    });

    it('flares while stunned', () => {
        const g = createGlow(0, G);
        stepGlow(g, 'stunned', STEP, G);
        expect(g.alpha).toBe(G.stunned);
    });

    it('ignores a non-positive or NaN frame time', () => {
        const g = createGlow(1, G);
        const before = { ...g };
        stepGlow(g, 'idle', NaN, G);
        stepGlow(g, 'idle', -1, G);
        expect(g.phase).toBe(before.phase);
        expect(g.alpha).toBe(before.alpha);
    });
});

describe('glowPhaseFor', () => {
    it('is deterministic, within one turn, and differs between spawn points', () => {
        expect(glowPhaseFor(10, 4)).toBe(glowPhaseFor(10, 4));
        const phases = [glowPhaseFor(10, 4), glowPhaseFor(11, 4), glowPhaseFor(10, 5), glowPhaseFor(30, 20)];
        for (const p of phases) {
            expect(p).toBeGreaterThanOrEqual(0);
            expect(p).toBeLessThan(Math.PI * 2);
        }
        expect(new Set(phases.map((p) => p.toFixed(3))).size).toBe(phases.length);
    });
});
