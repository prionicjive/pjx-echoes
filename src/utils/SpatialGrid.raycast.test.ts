import { describe, expect, it } from 'vitest';
import { SpatialGrid, createLightCollisionData, type GridRayHit } from './SpatialGrid';
import { buildCaveContours } from './CaveContourUtils';
import { ContourConfig } from '../config/ContourConfig';
import { RandomGenerator } from './RandomGenerator';
import { buildCave } from '../testing/caves';
import { bruteForceRaycast } from '../testing/rayReference';
import type { Segment } from './types';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
const S2 = Math.SQRT1_2;

/** Seeded ray mix that leans on the awkward cases: outside origins, axis / 45° rays, cell-boundary and endpoint origins. */
function* rays(segments: Segment[], count: number, seed: string, cellSize: number) {
    const rng = new RandomGenerator(seed);
    const r = () => rng.random();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const s of segments) {
        minX = Math.min(minX, s.a.x, s.b.x); maxX = Math.max(maxX, s.a.x, s.b.x);
        minY = Math.min(minY, s.a.y, s.b.y); maxY = Math.max(maxY, s.a.y, s.b.y);
    }
    const w = maxX - minX, h = maxY - minY;
    const axisDirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [S2, S2], [-S2, S2], [S2, -S2], [-S2, -S2]];
    const randomDir = () => { const a = r() * Math.PI * 2; return [Math.cos(a), Math.sin(a)]; };
    const endpoint = () => { const s = segments[Math.floor(r() * segments.length)]; return r() < 0.5 ? s.a : s.b; };

    for (let i = 0; i < count; i++) {
        const kind = r();
        let ox = minX + r() * w, oy = minY + r() * h;
        let d = randomDir();
        if (kind < 0.1) {
            // Outside the grid, mostly aimed back in
            const side = Math.floor(r() * 4);
            ox = side === 0 ? minX - 1 - r() * 10 : side === 1 ? maxX + 1 + r() * 10 : ox;
            oy = side === 2 ? minY - 1 - r() * 10 : side === 3 ? maxY + 1 + r() * 10 : oy;
            if (r() < 0.8) {
                const tx = minX + r() * w - ox, ty = minY + r() * h - oy, len = Math.hypot(tx, ty);
                d = [tx / len, ty / len];
            }
        } else if (kind < 0.3) {
            // Axis-aligned / exact 45°, often from a cell boundary or tile line
            d = axisDirs[Math.floor(r() * axisDirs.length)];
            if (r() < 0.5) ox = minX + Math.floor(r() * (w / cellSize)) * cellSize;
            if (r() < 0.5) oy = Math.round(oy);
        } else if (kind < 0.45) {
            // From a tile-lattice point aimed exactly at a segment endpoint (corner hits, ties)
            ox = Math.round(ox) + 0.5; oy = Math.round(oy) + 0.5;
            const p = endpoint(), tx = p.x - ox, ty = p.y - oy, len = Math.hypot(tx, ty);
            if (len > 0) d = [tx / len, ty / len];
        } else if (kind < 0.55) {
            // Starting exactly on a wall vertex
            const p = endpoint();
            ox = p.x; oy = p.y;
        }
        const maxT = r() < 0.2 ? Infinity : 0.5 + r() * 39.5;
        yield { ox, oy, dx: d[0], dy: d[1], maxT };
    }
}

function parity(segments: Segment[], grid: SpatialGrid, count: number, seed: string) {
    const hit: GridRayHit = { t: 0, index: 0 };
    const failures: string[] = [];
    let hits = 0, misses = 0;
    for (const { ox, oy, dx, dy, maxT } of rays(segments, count, seed, grid.cellSize)) {
        const ref = bruteForceRaycast(ox, oy, dx, dy, maxT, segments);
        const got = grid.raycast(ox, oy, dx, dy, maxT, hit);
        if (ref) hits++; else misses++;
        const ok = ref === null
            ? got === null
            : got !== null && got.index === ref.index && got.t === ref.t; // bit-identical, not just close
        if (!ok && failures.length < 5) {
            failures.push(`ray (${ox}, ${oy}) dir (${dx}, ${dy}) maxT ${maxT}: grid ${got && `${got.index}@${got.t}`}, ref ${ref && `${ref.index}@${ref.t}`}`);
        }
    }
    return { failures, hits, misses };
}

describe('SpatialGrid.raycast parity with brute force (real caves)', () => {
    it.each([1, 3, 6])('Depth %i: 10,000 rays match index and t', depth => {
        const { map } = buildCave(`raycast-parity-${depth}`, depth);
        const { edges } = buildCaveContours(map, { tileSize: 1, ...ContourConfig });
        const { failures, hits, misses } = parity(edges, createLightCollisionData(edges).grid!, 10_000, `rays-${depth}`);
        expect(failures).toEqual([]);
        expect(hits).toBeGreaterThan(5_000); // the mix really exercises hits and misses
        expect(misses).toBeGreaterThan(100);
    });

    it.each([1, 2.5, 7])('Depth 3 with %f m cells (other boundary alignments)', cellSize => {
        const { map } = buildCave('raycast-parity-3', 3);
        const { edges } = buildCaveContours(map, { tileSize: 1, ...ContourConfig });
        expect(parity(edges, new SpatialGrid(edges, cellSize), 3_000, `cells-${cellSize}`).failures).toEqual([]);
    });

    it('blocky contours (every wall on a tile line, many exact ties)', () => {
        const { map } = buildCave('raycast-parity-blocky', 3);
        const { edges } = buildCaveContours(map, { tileSize: 1, cornerRadius: 0, chordsPerQuarter: 1 });
        expect(parity(edges, new SpatialGrid(edges, 4), 5_000, 'blocky').failures).toEqual([]);
    });
});

describe('SpatialGrid.raycast', () => {
    it('returns the closest hit with its segment index', () => {
        const segs = [seg(10, -5, 10, 5), seg(3, -5, 3, 5), seg(6, -5, 6, 5)];
        expect(new SpatialGrid(segs, 4).raycast(0, 0, 1, 0, 100)).toEqual({ t: 3, index: 1 });
    });

    it('breaks exact ties toward the lowest index, wherever the duplicates sit', () => {
        const segs = [seg(0, 20, 1, 20), seg(8, -5, 8, 5), seg(8, -5, 8, 5)];
        expect(new SpatialGrid(segs, 4).raycast(0, 0, 1, 0, 100)).toEqual({ t: 8, index: 1 });
        // Shared endpoint at (8, 0): the later-indexed segment is registered in an earlier cell than the other
        const corner = [seg(0, 20, 1, 20), seg(8, 0, 12, 0), seg(5, 0, 8, 0)];
        expect(new SpatialGrid(corner, 4).raycast(8, -6, 0, 1, 100)).toEqual({ t: 6, index: 1 });
    });

    it('finds a wall lying exactly on a cell boundary', () => {
        // Grid starts at x = 0, cells are 4 m: x = 8 is a boundary; the wall is registered only in the right column
        const segs = [seg(0, 0, 0, 1), seg(8, -2, 8, 2), seg(12, -2, 12, 2)];
        const grid = new SpatialGrid(segs, 4);
        expect(grid.raycast(1, 0, 1, 0, 100)).toEqual({ t: 7, index: 1 });
        expect(grid.raycast(11, 0, -1, 0, 100)).toEqual({ t: 3, index: 1 });
    });

    it('scans both side cells where the ray crosses a cell corner', () => {
        // Going +x / -y through the cell corner (8, 8): the wall ending exactly there is registered only in
        // cell (2, 2), beside the diagonal step (1, 2) -> (2, 1). A plain DDA skips it and reports index 2.
        const segs = [seg(0, 0, 0.5, 0), seg(8, 8, 8, 12), seg(9, 4, 9, 8), seg(16, 16, 16, 17)];
        const hit = new SpatialGrid(segs, 4).raycast(6, 10, S2, -S2, 100);
        expect(hit?.index).toBe(1);
        expect(hit?.t).toBeCloseTo(2 * Math.SQRT2, 12);
    });

    it('handles rays starting outside the grid', () => {
        const segs = [seg(0, 0, 0, 10), seg(10, 0, 10, 10)];
        const grid = new SpatialGrid(segs, 4);
        expect(grid.raycast(-5, 5, 1, 0, 100)).toEqual({ t: 5, index: 0 });
        expect(grid.raycast(15, 5, -1, 0, 100)).toEqual({ t: 5, index: 1 });
        expect(grid.raycast(-5, 5, -1, 0, 100)).toBeNull(); // pointing away
        expect(grid.raycast(-5, 50, 1, 0, 100)).toBeNull(); // parallel, outside the slab
        expect(grid.raycast(-5, 5, 1, 0, 4)).toBeNull();    // maxT ends before the grid
    });

    it('handles zero-component directions both ways', () => {
        const segs = [seg(-5, 7, 5, 7), seg(-5, -3, 5, -3), seg(6, -5, 6, 5), seg(-2, -5, -2, 5)];
        const grid = new SpatialGrid(segs, 4);
        expect(grid.raycast(0, 0, 0, 1, 100)).toEqual({ t: 7, index: 0 });
        expect(grid.raycast(0, 0, 0, -1, 100)).toEqual({ t: 3, index: 1 });
        expect(grid.raycast(0, 0, 1, 0, 100)).toEqual({ t: 6, index: 2 });
        expect(grid.raycast(0, 0, -1, 0, 100)).toEqual({ t: 2, index: 3 });
    });

    it('respects maxT (inclusive, like raySegmentT)', () => {
        const grid = new SpatialGrid([seg(5, -1, 5, 1)], 4);
        expect(grid.raycast(0, 0, 1, 0, 4.99)).toBeNull();
        expect(grid.raycast(0, 0, 1, 0, 5)).toEqual({ t: 5, index: 0 });
    });

    it('returns null for a zero direction, a non-positive maxT or an empty grid', () => {
        const grid = new SpatialGrid([seg(5, -1, 5, 1)], 4);
        expect(grid.raycast(0, 0, 0, 0, 100)).toBeNull();
        expect(grid.raycast(0, 0, 1, 0, 0)).toBeNull();
        expect(new SpatialGrid([], 4).raycast(0, 0, 1, 0, 100)).toBeNull();
    });

    it('fills and returns the caller-owned result object', () => {
        const grid = new SpatialGrid([seg(5, -1, 5, 1)], 4);
        const out: GridRayHit = { t: -1, index: -1 };
        expect(grid.raycast(0, 0, 1, 0, 100, out)).toBe(out);
        expect(out).toEqual({ t: 5, index: 0 });
    });
});
