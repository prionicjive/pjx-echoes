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
});

describe('formatLeakLine', () => {
    it('joins groups and prints unavailable probes as n/a', () => {
        expect(formatLeakLine('reset #2', [{ tweens: 4, orphans: 0 }, { textures: 12, gfxCtx: null }]))
            .toBe('[leak] reset #2  tweens=4 orphans=0 | textures=12 gfxCtx=n/a');
    });
});
