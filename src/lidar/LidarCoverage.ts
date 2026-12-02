// Pure (no PIXI / Planck / DOM): which parts of each contour loop the LIDAR has already revealed in this level.
// Stored as sorted, merged arc-length intervals per loop, so memory is bounded by the cave's walls, not by how
// many times the player fires. A stretch is drawn only where it is not covered yet: the first pulse to reveal a
// stretch of wall keeps its colour, and later pulses add only the new parts.

/** Gaps and slivers up to this arc length (meters) count as covered / are dropped. */
const COVERAGE_EPS = 1e-6;

export class LidarCoverage {
    /** Per loop: flat [from0, to0, from1, to1, ...], sorted, non-overlapping, gaps > COVERAGE_EPS. */
    private readonly intervals: number[][];

    constructor(private readonly loopLength: ArrayLike<number>) {
        this.intervals = Array.from({ length: loopLength.length }, () => []);
    }

    /**
     * Marks `length` meters of loop k from arc length `from` (wrapping past the loop's start) as covered and
     * appends the parts that were not covered before to `out` as [from, to] pairs (no wrap, 0..loopLength).
     * Returns the number of pairs appended.
     */
    claim(k: number, from: number, length: number, out: number[]): number {
        const L = this.loopLength[k];
        if (!Number.isFinite(from) || !Number.isFinite(length) || !(length > COVERAGE_EPS) || !(L > 0)) return 0;
        if (length >= L - COVERAGE_EPS) return this.claimRange(k, 0, L, out);
        let start = ((from % L) + L) % L;
        if (L - start <= COVERAGE_EPS) start = 0; // snap to the loop's start (no ulp-wide seams)
        const end = start + length;
        if (end <= L + COVERAGE_EPS) return this.claimRange(k, start, end >= L - COVERAGE_EPS ? L : end, out);
        return this.claimRange(k, start, L, out) + this.claimRange(k, 0, end - L, out);
    }

    /** Total covered arc length of loop k (tests, debug). */
    coveredLength(k: number): number {
        const iv = this.intervals[k];
        let sum = 0;
        for (let i = 0; i < iv.length; i += 2) sum += iv[i + 1] - iv[i];
        return sum;
    }

    /** Covered intervals of loop k as [from, to] pairs (tests, debug). */
    covered(k: number): [number, number][] {
        const iv = this.intervals[k];
        const pairs: [number, number][] = [];
        for (let i = 0; i < iv.length; i += 2) pairs.push([iv[i], iv[i + 1]]);
        return pairs;
    }

    private claimRange(k: number, from: number, to: number, out: number[]): number {
        if (!(to - from > COVERAGE_EPS)) return 0; // also refuses NaN
        const iv = this.intervals[k];
        let added = 0;
        // Uncovered parts of [from, to]
        let cursor = from;
        let i = 0;
        while (i < iv.length && iv[i + 1] < from) i += 2;
        const firstTouch = i;
        for (; i < iv.length && iv[i] <= to; i += 2) {
            if (iv[i] - cursor > COVERAGE_EPS) { out.push(cursor, iv[i]); added++; }
            cursor = Math.max(cursor, iv[i + 1]);
        }
        if (to - cursor > COVERAGE_EPS) { out.push(cursor, to); added++; }
        // Merge [from, to] with every interval it touches (gap <= EPS) into one
        let lo = from, hi = to;
        let a = firstTouch;
        if (a > 0 && from - iv[a - 1] <= COVERAGE_EPS) a -= 2;
        let b = a;
        while (b < iv.length && iv[b] - hi <= COVERAGE_EPS) {
            lo = Math.min(lo, iv[b]);
            hi = Math.max(hi, iv[b + 1]);
            b += 2;
        }
        iv.splice(a, b - a, lo, hi);
        return added;
    }
}
