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

describe('LidarCoverage under random claim sequences', () => {
    const EPS = 1e-6; // COVERAGE_EPS

    it('refuses non-finite claims without touching the intervals', () => {
        const c = new LidarCoverage([10]);
        claim(c, 0, 2, 3);
        for (const [from, length] of [[NaN, 2], [Infinity, 2], [-Infinity, 2], [1, NaN], [1, Infinity], [1, -Infinity]]) {
            expect(claim(c, 0, from, length)).toEqual([]);
        }
        expect(c.covered(0)).toEqual([[2, 5]]);
    });

    it('keeps every loop sorted, disjoint and length-conserving after every claim', () => {
        const loops = [10, Math.PI, 0.5, 827.8189203220531];
        let seed = 12345;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

        for (let round = 0; round < 3; round++) {
            const c = new LidarCoverage(loops);
            for (let step = 0; step < 3000; step++) {
                const k = Math.floor(rnd() * loops.length);
                const L = loops[k];
                const from = pick([
                    () => (rnd() * 5 - 2) * L,                  // anywhere, incl. negative and several laps out
                    () => L - rnd() * 2 * EPS,                  // just below the loop end (snaps to 0)
                    () => rnd() * 2 * EPS,                      // just after the start
                    () => { const iv = c.covered(k); return iv.length ? pick(iv)[pick([0, 1])] + (rnd() - 0.5) * 4 * EPS : 0; },
                    () => pick([NaN, Infinity, -Infinity]),
                ])();
                const length = pick([
                    () => rnd() * L * 0.2,
                    () => rnd() * 1.5 * L,                      // may exceed the loop
                    () => EPS * (0.5 + rnd() * 1.5),            // slivers around COVERAGE_EPS
                    () => pick([NaN, Infinity, 0, -1]),
                ])();

                const before = c.covered(k);
                const beforeLength = c.coveredLength(k);
                const out: number[] = [];
                const n = c.claim(k, from, length, out);
                const label = `round ${round} step ${step}: claim(${k}, ${from}, ${length})`;
                expect(out.length, label).toBe(n * 2);

                // Handed-out parts: inside the loop, longer than EPS, and not covered before
                let handedOut = 0;
                for (let r = 0; r < n; r++) {
                    const [a, b] = [out[r * 2], out[r * 2 + 1]];
                    expect(a >= 0 && b <= L && b - a > EPS, label).toBe(true);
                    const mid = (a + b) / 2;
                    expect(before.some(([x, y]) => mid > x && mid < y), label).toBe(false);
                    handedOut += b - a;
                }
                if (!Number.isFinite(from) || !Number.isFinite(length) || !(length > EPS)) expect(n, label).toBe(0);

                // Intervals: finite, inside [0, L], sorted, disjoint, gaps over EPS
                const after = c.covered(k);
                after.forEach(([a, b], i) => {
                    expect(Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b <= L && b > a, label).toBe(true);
                    if (i > 0) expect(a - after[i - 1][1], label).toBeGreaterThan(EPS);
                });
                // Conserved: grows by what was handed out, plus at most the EPS-sized gaps/slivers merged away
                const grown = c.coveredLength(k) - beforeLength;
                expect(grown, label).toBeGreaterThanOrEqual(-1e-9);
                expect(Math.abs(grown - handedOut), label).toBeLessThanOrEqual(4 * EPS * (before.length + 2));
                expect(c.coveredLength(k), label).toBeLessThanOrEqual(L + 1e-9);
            }
        }
    });
});
