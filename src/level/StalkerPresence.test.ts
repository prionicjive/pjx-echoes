import { describe, expect, it } from 'vitest';
import { easePresence, presenceTarget } from './StalkerPresence';

const T = { farMeters: 10, nearMeters: 2, easeSeconds: 1 };

describe('presenceTarget', () => {
    it('is 0 with no Stalker or one beyond the far edge, 1 at or inside the near edge', () => {
        expect(presenceTarget(Infinity, T)).toBe(0);
        expect(presenceTarget(10, T)).toBe(0);
        expect(presenceTarget(25, T)).toBe(0);
        expect(presenceTarget(2, T)).toBe(1);
        expect(presenceTarget(0, T)).toBe(1);
    });

    it('rises smoothly and monotonically as the Stalker closes in', () => {
        expect(presenceTarget(6, T)).toBeCloseTo(0.5, 6);
        let last = 0;
        for (let d = 10; d >= 2; d -= 0.25) {
            const p = presenceTarget(d, T);
            expect(p).toBeGreaterThanOrEqual(last);
            last = p;
        }
    });

    it('treats NaN as no Stalker', () => {
        expect(presenceTarget(NaN, T)).toBe(0);
    });
});

describe('easePresence', () => {
    it('creeps toward the target instead of jumping', () => {
        const once = easePresence(0, 1, 1 / 60, T);
        expect(once).toBeGreaterThan(0);
        expect(once).toBeLessThan(0.05);
        expect(easePresence(0, 1, 1, T)).toBeCloseTo(1 - Math.exp(-1), 6);
    });

    it('is frame-rate independent', () => {
        let a = 0;
        for (let i = 0; i < 60; i++) a = easePresence(a, 1, 1 / 60, T);
        let b = 0;
        for (let i = 0; i < 30; i++) b = easePresence(b, 1, 1 / 30, T);
        expect(a).toBeCloseTo(b, 6);
    });

    it('ignores a negative dt and snaps with no ease time', () => {
        expect(easePresence(0.3, 1, -1, T)).toBe(0.3);
        expect(easePresence(0.3, 1, 0.01, { ...T, easeSeconds: 0 })).toBe(1);
    });
});
