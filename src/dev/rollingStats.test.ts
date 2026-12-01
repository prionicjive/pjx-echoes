import { describe, it, expect } from 'vitest';
import { RollingStats } from './rollingStats';

const fill = (s: RollingStats, values: number[]) => values.forEach(v => s.push(v));

describe('RollingStats', () => {
    it('reads 0 for every statistic when empty', () => {
        const s = new RollingStats(10);
        expect(s.count).toBe(0);
        expect(s.p50()).toBe(0);
        expect(s.p95()).toBe(0);
        expect(s.max()).toBe(0);
    });

    it('returns the lone value for a single sample', () => {
        const s = new RollingStats(10);
        s.push(7.5);
        expect(s.count).toBe(1);
        expect(s.p50()).toBe(7.5);
        expect(s.p95()).toBe(7.5);
        expect(s.max()).toBe(7.5);
    });

    it('does not depend on sample order', () => {
        const s = new RollingStats(10);
        fill(s, [9, 1, 5, 3, 7, 2, 10, 4, 8, 6]);
        expect(s.p50()).toBe(5);
        expect(s.p95()).toBe(10);
        expect(s.max()).toBe(10);
    });

    it('uses nearest-rank percentiles on 1..100', () => {
        const s = new RollingStats(100);
        fill(s, Array.from({ length: 100 }, (_, i) => 100 - i)); // 100..1, descending
        expect(s.p50()).toBe(50);
        expect(s.p95()).toBe(95);
        expect(s.max()).toBe(100);
    });

    it('works on a partially filled window (unused slots never leak in)', () => {
        const s = new RollingStats(120);
        fill(s, [4, 2, 6]);
        expect(s.count).toBe(3);
        expect(s.p50()).toBe(4);
        expect(s.p95()).toBe(6);
        expect(s.max()).toBe(6);
    });

    it('evicts the oldest samples on wraparound, including an old max', () => {
        const s = new RollingStats(5);
        fill(s, [100, 1, 2, 3, 4]); // full, max 100
        expect(s.max()).toBe(100);
        s.push(5); // overwrites the 100
        expect(s.count).toBe(5);
        expect(s.max()).toBe(5);
        expect(s.p50()).toBe(3);
        fill(s, [6, 7, 8, 9, 10]); // a full second lap
        expect(s.p50()).toBe(8);
        expect(s.p95()).toBe(10);
        expect(s.max()).toBe(10);
    });

    it('an old low value ages out of p50 too', () => {
        const s = new RollingStats(4);
        fill(s, [0, 10, 10, 10]);
        expect(s.p50()).toBe(10);
        fill(s, [20, 20, 20, 20]);
        expect(s.p50()).toBe(20);
        expect(s.p95()).toBe(20);
    });

    it('handles capacity 1', () => {
        const s = new RollingStats(1);
        fill(s, [3, 9, 2]);
        expect(s.count).toBe(1);
        expect(s.p50()).toBe(2);
        expect(s.p95()).toBe(2);
        expect(s.max()).toBe(2);
    });

    it('handles duplicates and zero', () => {
        const s = new RollingStats(6);
        fill(s, [0, 0, 0, 0, 0, 12]);
        expect(s.p50()).toBe(0);
        expect(s.p95()).toBe(12);
        expect(s.max()).toBe(12);
    });

    it('reset clears the window', () => {
        const s = new RollingStats(5);
        fill(s, [1, 2, 3, 4, 5, 6, 7]);
        s.reset();
        expect(s.count).toBe(0);
        expect(s.max()).toBe(0);
        s.push(2);
        expect(s.p50()).toBe(2);
        expect(s.max()).toBe(2);
    });

    it('reads are repeatable and do not disturb the window', () => {
        const s = new RollingStats(8);
        fill(s, [8, 3, 5, 1]);
        const first = [s.p50(), s.p95(), s.max()];
        expect([s.p50(), s.p95(), s.max()]).toEqual(first);
        s.push(2);
        expect(s.count).toBe(5);
        expect(s.p50()).toBe(3);
    });

    it('stays bounded over many pushes', () => {
        const s = new RollingStats(120);
        for (let i = 0; i < 100_000; i++) s.push(i % 1000);
        expect(s.count).toBe(120);
        expect(s.max()).toBeLessThan(1000);
    });

    it('rejects a non-positive or fractional capacity', () => {
        expect(() => new RollingStats(0)).toThrow(RangeError);
        expect(() => new RollingStats(-3)).toThrow(RangeError);
        expect(() => new RollingStats(2.5)).toThrow(RangeError);
    });

    it('fractionAbove counts samples strictly above the threshold (0 when empty)', () => {
        const s = new RollingStats(10);
        expect(s.fractionAbove(5)).toBe(0);
        for (const v of [1, 5, 5, 6, 9]) s.push(v);
        expect(s.fractionAbove(5)).toBeCloseTo(2 / 5); // only 6 and 9
        expect(s.fractionAbove(0)).toBe(1);
        expect(s.fractionAbove(9)).toBe(0);
    });

    it('fractionAbove follows the window after wraparound', () => {
        const s = new RollingStats(4);
        for (const v of [100, 100, 100, 100]) s.push(v);
        for (const v of [1, 1, 1, 200]) s.push(v); // the old 100s are gone
        expect(s.fractionAbove(50)).toBeCloseTo(1 / 4);
    });
});
