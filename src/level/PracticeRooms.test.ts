import { describe, expect, it } from 'vitest';
import { TutorialConfig } from '../config/TutorialConfig.ts';
import { parseAsciiRoom } from './AsciiRoom';
import { solveGates } from './GateSolve';
import { createMergedEdgesFromTilemap } from '../testing/blockyEdges';
import { TileKind, isSolid } from '../utils/TileKind';

describe('parseAsciiRoom', () => {
    it('parses a tiny room', () => {
        const { map, skeleton } = parseAsciiRoom(['#####', '#PsG#', '#T.E#', '#####'], 0xff0000);
        expect(skeleton.dimensions).toEqual({ width: 5, height: 4 });
        expect(skeleton.playerSpawnPosition).toEqual({ x: 1, y: 1 });
        expect(skeleton.torchPositions).toEqual([{ x: 1, y: 2 }]);
        expect(skeleton.exitGroups).toEqual([{
            id: 0, exitPosition: { x: 3, y: 2 }, gatesPositions: [{ x: 3, y: 1 }], switchPosition: { x: 2, y: 1 }, color: 0xff0000,
        }]);
        const [W, O] = [TileKind.Wall, TileKind.Open];
        expect(map[0]).toEqual([W, W, W, W, W]);
        expect(map[1]).toEqual([W, O, O, O, W]);
    });
    it('rejects ragged rows, unknown tiles, missing spawn, and gates without a switch', () => {
        expect(() => parseAsciiRoom(['###', '#P#', '##'], 0)).toThrow(/row 2/);
        expect(() => parseAsciiRoom(['###', '#?#', '###'], 0)).toThrow(/Unknown/);
        expect(() => parseAsciiRoom(['###', '#.#', '###'], 0)).toThrow(/spawn/);
        expect(() => parseAsciiRoom(['#####', '#PGE#', '#####'], 0)).toThrow(/switch/);
    });
    it('parses K as a Stalker', () => {
        const { skeleton } = parseAsciiRoom(['#####', '#P.K#', '#####'], 0);
        expect(skeleton.stalkerPositions).toEqual([{ x: 3, y: 1 }]);
    });
    it('allows an ungated exit with no switch', () => {
        const { skeleton } = parseAsciiRoom(['####', '#PE#', '####'], 0);
        expect(skeleton.exitGroups[0].switchPosition).toBeUndefined();
    });
});

describe('practice rooms', () => {
    it('there are 5 rooms', () => { expect(TutorialConfig.rooms).toHaveLength(5); });

    TutorialConfig.rooms.forEach((room, i) => {
        describe(`room ${i + 1}`, () => {
            const { map, skeleton } = parseAsciiRoom(room.rows, 0x448aff);
            const group = skeleton.exitGroups[0];

            it('is rectangular and fully enclosed by walls', () => {
                const { width, height } = skeleton.dimensions;
                expect(room.rows.every(r => r.length === width)).toBe(true);
                for (let x = 0; x < width; x++) { expect(isSolid(map[0][x])).toBe(true); expect(isSolid(map[height - 1][x])).toBe(true); }
                for (let y = 0; y < height; y++) { expect(isSolid(map[y][0])).toBe(true); expect(isSolid(map[y][width - 1])).toBe(true); }
            });
            it('has one spawn on an open tile, and exactly one exit group', () => {
                expect(room.rows.join('').split('P')).toHaveLength(2);
                expect(skeleton.exitGroups).toHaveLength(1);
            });
            it('gates always come with a switch', () => {
                if (group.gatesPositions.length > 0) expect(group.switchPosition).toBeDefined();
            });
            it('a room that reveals the map has Sentries to collect', () => {
                if (room.revealsMap) expect(skeleton.sentryPositions.length).toBeGreaterThan(0);
            });
            it('spawn reaches the switch with the gates closed, then the exit and all pickups once it opens them', () => {
                const solve = solveGates(map, skeleton);
                expect(solve.switchReachableAllClosed).toEqual([true]);
                expect(solve.exitReachable).toEqual([true]);
                const targets = [group.switchPosition, ...skeleton.torchPositions, ...skeleton.sentryPositions, ...skeleton.stalkerPositions];
                for (const p of targets) if (p) expect(solve.finalReach.has(`${p.x},${p.y}`), `${p.x},${p.y}`).toBe(true);
            });
            it('merged edges are closed (even vertex degree)', () => {
                const degree = new Map<string, number>();
                for (const { a, b } of createMergedEdgesFromTilemap(map))
                    for (const p of [a, b]) degree.set(`${p.x},${p.y}`, (degree.get(`${p.x},${p.y}`) ?? 0) + 1);
                for (const d of degree.values()) expect(d % 2).toBe(0);
            });
        });
    });
});
