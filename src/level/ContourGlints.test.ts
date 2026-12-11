import { describe, expect, it } from 'vitest';
import { buildCaveContours } from '../utils/CaveContourUtils';
import type { TileMap } from '../utils/TileKind';
import { GlintSweep, outcropCorners } from './ContourGlints';

const CONTOUR = { tileSize: 1, cornerRadius: 0.4, chordsPerQuarter: 4 };
/** A 9 x 9 room walled all round, with one rock tile in its middle (tile 4, 4). */
const ROOM: TileMap = Array.from({ length: 9 }, (_, y) =>
    Array.from({ length: 9 }, (_, x) => (x === 0 || y === 0 || x === 8 || y === 8 || (x === 4 && y === 4) ? 1 : 0)),
) as TileMap;

const points = (c: Float64Array) => Array.from({ length: c.length / 2 }, (_, i) => [c[2 * i], c[2 * i + 1]]);

describe('outcropCorners (#154, contour drips)', () => {
    it('finds the four corners of a rock pillar, not the room corners, pushed into the air', () => {
        const corners = points(outcropCorners(buildCaveContours(ROOM, CONTOUR).loops, 0.1, 0.1));
        expect(corners).toHaveLength(4);
        // One at each tile corner of the pillar (4..5 x 4..5): the rounded corner's tip, a little off the rock
        const tips = [[4, 4], [5, 4], [4, 5], [5, 5]].map(([cx, cy]) =>
            corners.findIndex(([x, y]) => Math.hypot(x - cx, y - cy) < 0.15));
        expect(new Set(tips).size).toBe(4);
        expect(tips).not.toContain(-1);
    });

    it('thins corners closer than the spacing', () => {
        expect(outcropCorners(buildCaveContours(ROOM, CONTOUR).loops, 2, 0.1).length / 2).toBe(1);
    });
});

describe('GlintSweep', () => {
    const corners = Float64Array.from([3, 0, 1, 0, 30, 0, 2, 0]);
    it('hands out each corner once per pulse, nearest first, as the front passes it', () => {
        const sweep = new GlintSweep(corners, 25);
        const out: number[] = [], dist: number[] = [];
        expect(sweep.reached({ id: 1, originX: 0, originY: 0, radius: 1.5 }, out, dist)).toBe(1);
        expect(sweep.reached({ id: 1, originX: 0, originY: 0, radius: 5 }, out, dist)).toBe(2);
        expect(sweep.reached({ id: 1, originX: 0, originY: 0, radius: 25 }, out, dist)).toBe(0); // 30 m is past the reach
        expect(out).toEqual([2, 6, 0]);
        expect(dist).toEqual([1, 2, 3]);
        // A new pulse starts over
        expect(sweep.reached({ id: 2, originX: 0, originY: 0, radius: 5 }, out, dist)).toBe(3);
    });
});
