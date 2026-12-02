import { describe, expect, it } from 'vitest';
import { SpatialGrid, createLightCollisionData, gatherNearbySegments } from './SpatialGrid';
import type { Segment } from './types';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });

function randomSegments(n: number, size: number, maxLen: number, seed = 42): Segment[] {
    let s = seed;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    return Array.from({ length: n }, () => {
        const x = rnd() * size, y = rnd() * size;
        return seg(x, y, x + (rnd() - 0.5) * maxLen, y + (rnd() - 0.5) * maxLen);
    });
}

const bruteForce = (segs: Segment[], b: { minX: number; maxX: number; minY: number; maxY: number }) =>
    segs.filter(s =>
        !(Math.max(s.a.x, s.b.x) < b.minX || Math.min(s.a.x, s.b.x) > b.maxX ||
          Math.max(s.a.y, s.b.y) < b.minY || Math.min(s.a.y, s.b.y) > b.maxY));

describe('SpatialGrid', () => {
    const segs = randomSegments(400, 100, 12);
    const grid = new SpatialGrid(segs, 4);

    it('returns exactly the segments whose AABB overlaps the query (same set as brute force)', () => {
        for (let i = 0; i < 100; i++) {
            const cx = (i * 37) % 100, cy = (i * 53) % 100, r = 2 + (i % 9);
            const bounds = { minX: cx - r, maxX: cx + r, minY: cy - r, maxY: cy + r };
            const out: Segment[] = [];
            const n = grid.query(bounds, out);
            const expected = bruteForce(segs, bounds);
            expect(n).toBe(expected.length);
            expect(new Set(out.slice(0, n))).toEqual(new Set(expected));
        }
    });

    it('queryIndices returns the indices of exactly what query returns, in the same order', () => {
        const idx: number[] = [];
        const out: Segment[] = [];
        for (let i = 0; i < 100; i++) {
            const cx = (i * 41) % 100, cy = (i * 29) % 100, r = 1 + (i % 11);
            const bounds = { minX: cx - r, maxX: cx + r, minY: cy - r, maxY: cy + r };
            const n = grid.queryIndices(bounds, idx);
            expect(grid.query(bounds, out)).toBe(n);
            expect(idx.slice(0, n).map(k => segs[k])).toEqual(out.slice(0, n));
            expect(new Set(idx.slice(0, n)).size).toBe(n);
            expect(n).toBe(bruteForce(segs, bounds).length);
        }
    });

    it('returns each segment at most once even when it spans many cells', () => {
        const long = new SpatialGrid([seg(0, 0, 50, 50), seg(10, 10, 12, 12)], 4);
        const out: Segment[] = [];
        const n = long.query({ minX: -5, maxX: 60, minY: -5, maxY: 60 }, out);
        expect(n).toBe(2);
        expect(new Set(out.slice(0, n)).size).toBe(2);
    });

    it('stays small: a light-sized query touches a small fraction of the cave', () => {
        const out: Segment[] = [];
        const n = grid.query({ minX: 40, maxX: 46, minY: 40, maxY: 46 }, out);
        expect(n).toBeLessThan(segs.length / 4);
    });

    it('handles queries entirely outside the grid and empty grids', () => {
        const out: Segment[] = [];
        expect(grid.query({ minX: 1e6, maxX: 1e6 + 1, minY: 1e6, maxY: 1e6 + 1 }, out)).toBe(0);
        expect(new SpatialGrid([], 4).query({ minX: -1, maxX: 1, minY: -1, maxY: 1 }, out)).toBe(0);
    });

    it('reuses the scratch array across queries without leaking old results into the count', () => {
        const out: Segment[] = [];
        const a = grid.query({ minX: 0, maxX: 100, minY: 0, maxY: 100 }, out);
        const b = grid.query({ minX: 0, maxX: 1, minY: 0, maxY: 1 }, out);
        expect(a).toBe(segs.length);
        expect(b).toBeLessThan(a);
    });

    it('rejects a non-positive cell size', () => {
        expect(() => new SpatialGrid([], 0)).toThrow();
    });
});

describe('gatherNearbySegments', () => {
    it('with and without a grid yields the same hits', () => {
        const segs = randomSegments(300, 80, 10, 9);
        const withGrid = createLightCollisionData(segs);
        const without = { segments: segs, grid: null };
        const bounds = { minX: 20, maxX: 34, minY: 30, maxY: 44 };
        const a: Segment[] = [], b: Segment[] = [];
        const na = gatherNearbySegments(withGrid, bounds, a);
        const nb = gatherNearbySegments(without, bounds, b);
        expect(nb).toBe(bruteForce(segs, bounds).length);
        expect(na).toBe(nb);
        expect(new Set(a.slice(0, na))).toEqual(new Set(b.slice(0, nb)));
    });
});
