import { describe, expect, it } from 'vitest';
import { LidarCoverage } from './LidarCoverage';

const pairs = (flat: number[]) => Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]]);

function claim(c: LidarCoverage, k: number, from: number, length: number) {
    const out: number[] = [];
    const n = c.claim(k, from, length, out);
    expect(out.length).toBe(n * 2);
    return pairs(out);
}

describe('LidarCoverage', () => {
    it('hands out a new stretch whole, then nothing for the same stretch again', () => {
        const c = new LidarCoverage([10]);
        expect(claim(c, 0, 2, 3)).toEqual([[2, 5]]);
        expect(claim(c, 0, 2, 3)).toEqual([]);
        expect(claim(c, 0, 3, 1)).toEqual([]);
        expect(c.covered(0)).toEqual([[2, 5]]);
    });

    it('hands out only the uncovered parts of an overlapping stretch and merges', () => {
        const c = new LidarCoverage([10]);
        claim(c, 0, 2, 1);   // [2, 3]
        claim(c, 0, 5, 1);   // [5, 6]
        expect(claim(c, 0, 1, 7)).toEqual([[1, 2], [3, 5], [6, 8]]);
        expect(c.covered(0)).toEqual([[1, 8]]);
        expect(c.coveredLength(0)).toBe(7);
    });

    it('joins touching stretches into one interval', () => {
        const c = new LidarCoverage([10]);
        claim(c, 0, 1, 1);
        claim(c, 0, 3, 1);
        expect(claim(c, 0, 2, 1)).toEqual([[2, 3]]);
        expect(c.covered(0)).toEqual([[1, 4]]);
        claim(c, 0, 4 + 1e-7, 1); // a gap below COVERAGE_EPS counts as touching
        expect(c.covered(0)).toHaveLength(1);
        expect(c.covered(0)[0][1]).toBeCloseTo(5, 6);
    });

    it('splits a stretch that wraps past the loop start', () => {
        const c = new LidarCoverage([10]);
        expect(claim(c, 0, 9, 2)).toEqual([[9, 10], [0, 1]]);
        expect(claim(c, 0, -0.5, 2)).toEqual([[1, 1.5]]); // -0.5 is 9.5 on this loop
        expect(c.covered(0)).toEqual([[0, 1.5], [9, 10]]);
    });

    it('covers a whole loop at most once', () => {
        const c = new LidarCoverage([10]);
        expect(claim(c, 0, 3, 25)).toEqual([[0, 10]]);
        expect(claim(c, 0, 0, 10)).toEqual([]);
    });

    it('ignores empty or sliver stretches and keeps loops apart', () => {
        const c = new LidarCoverage([10, 4]);
        expect(claim(c, 0, 1, 0)).toEqual([]);
        expect(claim(c, 0, 1, 1e-8)).toEqual([]);
        expect(claim(c, 1, 1, 1)).toEqual([[1, 2]]);
        expect(c.coveredLength(0)).toBe(0);
        expect(c.coveredLength(1)).toBe(1);
    });
});
