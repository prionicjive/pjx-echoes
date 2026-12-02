import { describe, it, expect } from 'vitest';
import { buildWallRegions, regionArea } from './WallRegions';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { isSolid, type TileMap } from '../utils/TileKind';

const ring = (x0: number, y0: number, x1: number, y1: number) => [
    { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];
const bounds = { minX: 0, minY: 0, maxX: 20, maxY: 20 };

describe('buildWallRegions', () => {
    it('cuts a floor loop out of the padded rect', () => {
        const r = buildWallRegions([ring(5, 5, 10, 10)], bounds, 0);
        expect(r).toHaveLength(1);
        expect(r[0].holes).toHaveLength(1);
        expect(regionArea(r[0])).toBeCloseTo(400 - 25);
    });
    it('nests island and pocket (floor > island > pocket)', () => {
        const r = buildWallRegions([ring(2, 2, 18, 18), ring(5, 5, 15, 15), ring(8, 8, 12, 12)], bounds, 0);
        expect(r).toHaveLength(2);
        expect(r.reduce((s, x) => s + regionArea(x), 0)).toBeCloseTo(400 - 256 + 100 - 16);
    });
    it('wall region area equals wall tile area on a real grid (blocky corners)', () => {
        const grid: TileMap = [
            [1, 1, 1, 1, 1, 1, 1],
            [1, 0, 0, 0, 0, 0, 1],
            [1, 0, 1, 1, 1, 0, 1],
            [1, 0, 1, 0, 1, 0, 1],
            [1, 0, 1, 1, 1, 0, 1],
            [1, 0, 0, 0, 0, 0, 1],
            [1, 1, 1, 1, 1, 1, 1],
        ];
        const c = buildCaveContours(grid, { tileSize: 1, cornerRadius: 0, chordsPerQuarter: 1 });
        const regions = buildWallRegions(c.loops.map(l => l.vertices), { minX: 0, minY: 0, maxX: 7, maxY: 7 }, 0);
        const walls = grid.flat().filter(isSolid).length;
        expect(regions.reduce((s, x) => s + regionArea(x), 0)).toBeCloseTo(walls);
    });
    it('rounded corners only shrink the wall area slightly', () => {
        const grid: TileMap = [[1, 1, 1, 1], [1, 0, 0, 1], [1, 0, 0, 1], [1, 1, 1, 1]];
        const c = buildCaveContours(grid, { tileSize: 1, cornerRadius: 0.4, chordsPerQuarter: 4 });
        const a = buildWallRegions(c.loops.map(l => l.vertices), { minX: 0, minY: 0, maxX: 4, maxY: 4 }, 0)
            .reduce((s, x) => s + regionArea(x), 0);
        expect(a).toBeGreaterThan(12);
        expect(a).toBeLessThan(12.5);
    });
});
