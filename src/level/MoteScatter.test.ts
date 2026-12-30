import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { MotesConfig } from '../config/MotesConfig';
import { buildCave, buildTutorialRoom } from '../testing/caves';
import { createLightCollisionData } from '../utils/SpatialGrid';
import { isSolid } from '../utils/TileKind';
import { scatterMotes } from './MoteScatter';

const scatter = (cave: ReturnType<typeof buildCave> | ReturnType<typeof buildTutorialRoom>, seed = cave.seed) =>
    scatterMotes(cave.map, createLightCollisionData(cave.contours.edges).grid!, seed);

describe('scatterMotes', () => {
    it.each([1, 6])('fills a depth %i cave without crowding it', depth => {
        const cave = buildCave('echo1', depth);
        const open = cave.map.flat().filter(tile => !isSolid(tile)).length;
        const count = scatter(cave).length / 2;
        expect(count).toBeGreaterThan(open * MotesConfig.perOpenTile * 0.6);
        expect(count).toBeLessThanOrEqual(open * MotesConfig.perOpenTile);
    });

    it('keeps homes on open tiles, farther from the rock than a mote can drift', () => {
        const { map, contours } = buildCave('echo1', 1);
        const homes = scatter(buildCave('echo1', 1));
        let nearest = Infinity;
        for (let i = 0; i < homes.length; i += 2) {
            const [x, y] = [homes[i], homes[i + 1]];
            expect(isSolid(map[Math.floor(y)][Math.floor(x)])).toBe(false);
            for (const { a, b } of contours.edges) {
                if (Math.min(Math.abs(a.x - x), Math.abs(b.x - x)) > 3 || Math.min(Math.abs(a.y - y), Math.abs(b.y - y)) > 3) continue;
                for (let t = 0; t < 1; t += 0.1) nearest = Math.min(nearest, Math.hypot(a.x + (b.x - a.x) * t - x, a.y + (b.y - a.y) * t - y));
            }
        }
        expect(nearest).toBeGreaterThan((MotesConfig.drift * Math.SQRT2 + MotesConfig.maxSize / 2) / Config.PixelsPerMeter);
    });

    it('puts the same motes in the same cave, and others in another', () => {
        const cave = buildCave('echo1', 1);
        expect(scatter(cave)).toEqual(scatter(cave));
        expect(scatter(cave, 'other')).not.toEqual(scatter(cave));
    });

    it('works in a tutorial room', () => {
        expect(scatter(buildTutorialRoom(0)).length).toBeGreaterThan(0);
    });
});
