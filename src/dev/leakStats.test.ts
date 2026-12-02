import { describe, it, expect } from 'vitest';
import { findDriftingMetrics, formatLeakLine } from './leakStats';

describe('findDriftingMetrics', () => {
    it('reports nothing for flat counts', () => {
        const samples = Array.from({ length: 8 }, () => ({ tweens: 4, textures: 12 }));
        expect(findDriftingMetrics(samples)).toEqual([]);
    });

    it('flags a steady climb over the window', () => {
        const samples = [3, 4, 5, 5, 6].map(t => ({ tweens: t, textures: 12 }));
        expect(findDriftingMetrics(samples, 5)).toEqual(['tweens']);
    });

    it('does not flag noisy counts that go back down', () => {
        const samples = [4, 5, 4, 5, 6].map(t => ({ tweens: t }));
        expect(findDriftingMetrics(samples, 5)).toEqual([]);
    });

    it('only looks at the most recent window (early warm-up growth is forgiven)', () => {
        const samples = [1, 2, 3, 4, 9, 9, 9, 9, 9].map(p => ({ pooled: p }));
        expect(findDriftingMetrics(samples, 5)).toEqual([]);
    });

    it('needs a full window before judging', () => {
        expect(findDriftingMetrics([{ a: 1 }, { a: 2 }], 5)).toEqual([]);
        expect(findDriftingMetrics([{ a: 1 }, { a: 2 }], 1)).toEqual([]);
    });

    it('skips ignored and unavailable metrics', () => {
        const samples = [1, 2, 3].map(v => ({ pooled: v, gfx: v === 2 ? null : v, tweens: v }));
        expect(findDriftingMetrics(samples, 3, ['pooled'])).toEqual(['tweens']);
    });

    describe('driven metrics (spriteCache follows pooled)', () => {
        const drivenBy = { spriteCache: 'pooled' };
        const run = (spriteCache: number[], pooled: number[]) =>
            findDriftingMetrics(spriteCache.map((c, i) => ({ spriteCache: c, pooled: pooled[i] })), 5, ['pooled'], drivenBy);

        it('ignores pool warm-up (the real reset log that tripped the warning)', () => {
            expect(run([1, 19, 40, 40, 110], [0, 2, 5, 5, 15])).toEqual([]);
            expect(run([19, 40, 40, 110, 187], [2, 5, 5, 15, 26])).toEqual([]);
        });

        it('still flags a climb once the driver has levelled off', () => {
            expect(run([170, 172, 175, 180, 190], [26, 26, 26, 26, 26])).toEqual(['spriteCache']);
        });

        it('does not flag a flat driven metric after warm-up', () => {
            expect(run([173, 175, 170, 177, 173], [26, 26, 26, 26, 26])).toEqual([]);
        });

        it('judges the metric normally when the driver is unavailable', () => {
            const samples = [1, 2, 3, 4, 5].map(v => ({ spriteCache: v, pooled: null }));
            expect(findDriftingMetrics(samples, 5, ['pooled'], drivenBy)).toEqual(['spriteCache']);
        });

        it('does not shield other metrics', () => {
            const samples = [1, 2, 3, 4, 5].map(v => ({ spriteCache: v, pooled: v, tweens: v }));
            expect(findDriftingMetrics(samples, 5, ['pooled'], drivenBy)).toEqual(['tweens']);
        });
    });
});

describe('formatLeakLine', () => {
    it('joins groups and prints unavailable probes as n/a', () => {
        expect(formatLeakLine('reset #2', [{ tweens: 4, orphans: 0 }, { textures: 12, gfxCtx: null }]))
            .toBe('[leak] reset #2  tweens=4 orphans=0 | textures=12 gfxCtx=n/a');
    });
});
