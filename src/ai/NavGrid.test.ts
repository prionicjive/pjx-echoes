import { describe, expect, it } from 'vitest';
import type { GridRayHit } from '../utils/SpatialGrid';
import { TileKind, type TileMap } from '../utils/TileKind';
import type { Point } from '../utils/types';
import { NavGrid, type WallRaycaster } from './NavGrid';

/** '#' wall, anything else open; 'G' tiles are returned as gate positions. */
function grid(rows: string[]): { map: TileMap; gates: Point[] } {
    const gates: Point[] = [];
    const map = rows.map((row, y) => [...row].map((ch, x) => {
        if (ch === 'G') gates.push({ x, y });
        return ch === '#' ? TileKind.Wall : TileKind.Open;
    }));
    return { map, gates };
}

const at = (nav: NavGrid, field: Int32Array, x: number, y: number) => field[y * nav.width + x];

describe('NavGrid fields', () => {
    it('counts tile steps along a corridor', () => {
        const nav = new NavGrid(grid(['#####', '#...#', '#####']).map);
        const field = nav.fieldTo(1, 1)!;
        expect([at(nav, field, 1, 1), at(nav, field, 2, 1), at(nav, field, 3, 1)]).toEqual([0, 1, 2]);
        expect(at(nav, field, 0, 0)).toBe(-1);
    });

    it('is the Chebyshev distance in an open room (8-connected)', () => {
        const nav = new NavGrid(grid(['.....', '.....', '.....', '.....', '.....']).map);
        const field = nav.fieldTo(2, 2)!;
        for (let y = 0; y < 5; y++) {
            for (let x = 0; x < 5; x++) {
                expect(at(nav, field, x, y)).toBe(Math.max(Math.abs(x - 2), Math.abs(y - 2)));
            }
        }
    });

    it('never cuts a corner: a diagonal step needs both orthogonal tiles open', () => {
        const pinched = new NavGrid(grid(['.#', '#.']).map);
        expect(at(pinched, pinched.fieldTo(0, 0)!, 1, 1)).toBe(-1);

        const oneSide = new NavGrid(grid(['..', '#.']).map);
        expect(at(oneSide, oneSide.fieldTo(0, 0)!, 1, 1)).toBe(2);
    });

    it('treats out of bounds as wall even when border tiles are open', () => {
        const nav = new NavGrid(grid(['...', '...']).map);
        const field = nav.fieldTo(0, 0)!;
        expect(field.length).toBe(6);
        expect(Math.max(...field)).toBe(2);
        expect(nav.isOpen(-1, 0)).toBe(false);
        expect(nav.isOpen(3, 0)).toBe(false);
        expect(nav.fieldTo(5, 5)).toBeNull();
        expect(nav.lineClear(0.5, 0.5, -2.5, 0.5)).toBe(false);
    });

    it('marks unreachable pockets -1', () => {
        const nav = new NavGrid(grid(['..#..', '..#..']).map);
        const field = nav.fieldTo(0, 0)!;
        expect(at(nav, field, 4, 1)).toBe(-1);
        expect(at(nav, field, 1, 1)).toBe(1);
    });

    it('roots a wall target at its first open neighbour, and gives null when walled in', () => {
        const nav = new NavGrid(grid(['...', '.#.', '...']).map);
        const field = nav.fieldTo(1, 1)!;
        expect(at(nav, field, 2, 1)).toBe(0); // first neighbour in step order: +x
        expect(new NavGrid(grid(['###', '###', '###']).map).fieldTo(1, 1)).toBeNull();
    });
});

describe('NavGrid gates and cache', () => {
    const corridor = grid(['#######', '#..G..#', '#######']);

    it('blocks and unblocks a gate group, bumping the version', () => {
        const nav = new NavGrid(corridor.map);
        const v0 = nav.version;
        nav.blockGroup(0, corridor.gates);
        expect(nav.version).toBe(v0 + 1);
        expect(nav.isOpen(3, 1)).toBe(false);
        expect(at(nav, nav.fieldTo(1, 1)!, 5, 1)).toBe(-1);

        expect(nav.unblockGroup(0)).toBe(true);
        expect(nav.unblockGroup(0)).toBe(false);
        expect(nav.version).toBe(v0 + 2);
        expect(at(nav, nav.fieldTo(1, 1)!, 5, 1)).toBe(4);
    });

    it('reuses a cached field until the version changes', () => {
        const nav = new NavGrid(corridor.map, { cacheSize: 2 });
        const a = nav.fieldTo(1, 1);
        const b = nav.fieldTo(1, 1);
        expect(b).toBe(a);
        expect(nav.bfsCount).toBe(1);

        nav.blockGroup(0, corridor.gates);
        nav.fieldTo(1, 1);
        expect(nav.bfsCount).toBe(2);
    });

    it('recycles the least recently used array when full', () => {
        const nav = new NavGrid(corridor.map, { cacheSize: 2 });
        const a = nav.fieldTo(1, 1);
        nav.fieldTo(2, 1);
        nav.fieldTo(1, 1); // touch a
        const c = nav.fieldTo(5, 1); // evicts (2, 1)
        expect(c).not.toBe(a);
        expect(nav.fieldTo(1, 1)).toBe(a);
        expect(nav.bfsCount).toBe(3);
    });
});

describe('NavGrid lineClear and steerTarget', () => {
    it('rejects lines through walls, gates and pinched corners', () => {
        const { map, gates } = grid(['.....', '..G..', '.#...']);
        const nav = new NavGrid(map);
        nav.blockGroup(1, gates);
        expect(nav.lineClear(0.5, 0.5, 4.5, 0.5)).toBe(true);
        expect(nav.lineClear(0.5, 1.5, 4.5, 1.5)).toBe(false); // through the gate
        expect(nav.lineClear(0.5, 2.5, 2.5, 2.5)).toBe(false); // through the wall
        // Exactly through the corner between (1,1) and (2,2)... with (1,2) a wall
        expect(nav.lineClear(0.5, 0.5, 2.5, 2.5)).toBe(false);
    });

    it('also asks the wall raycaster, with side rays at ±clearance', () => {
        const calls: number[] = [];
        const sideHit: WallRaycaster = {
            raycast(ox: number, _oy: number, _dx: number, _dy: number, _maxT: number, out?: GridRayHit) {
                calls.push(ox);
                return calls.length === 2 ? (out ?? { t: 1, index: 0 }) : null;
            },
        };
        const nav = new NavGrid(grid(['.....']).map, { walls: sideHit, clearance: 0.3 });
        expect(nav.lineClear(0.5, 0.5, 4.5, 0.5)).toBe(false);
        expect(calls.length).toBe(2);
    });

    it('aims straight at a target in a clear line', () => {
        const nav = new NavGrid(grid(['.....', '.....']).map);
        const out = { x: 0, y: 0 };
        expect(nav.steerTarget(0.5, 0.5, 4.2, 1.3, 4, out)).toBe(true);
        expect(out).toEqual({ x: 4.2, y: 1.3 });
    });

    it('stops its look-ahead at the corner of an L-shaped corridor', () => {
        const nav = new NavGrid(grid([
            '######',
            '#....#',
            '####.#',
            '####.#',
            '######',
        ]).map);
        const out = { x: 0, y: 0 };
        expect(nav.steerTarget(1.5, 1.5, 4.5, 3.5, 8, out)).toBe(true);
        expect(out).toEqual({ x: 4.5, y: 1.5 });
    });

    it('returns false for an unreachable target', () => {
        const nav = new NavGrid(grid(['..#..']).map);
        expect(nav.steerTarget(0.5, 0.5, 4.5, 0.5, 4, { x: 0, y: 0 })).toBe(false);
    });

    it('starts from the best open neighbour when its own tile reads as blocked', () => {
        const { map, gates } = grid(['#######', '#.#G..#', '#.....#', '#######']);
        const nav = new NavGrid(map);
        nav.blockGroup(0, gates);
        const out = { x: 0, y: 0 };
        // Body centre overlapping the gate tile, target behind the wall on the left: the orthogonal step down wins
        // over the diagonal past the wall corner
        expect(nav.steerTarget(3.5, 1.5, 1.5, 1.5, 4, out)).toBe(true);
        expect(out).toEqual({ x: 3.5, y: 2.5 });
    });
});

describe('NavGrid randomOpenNear', () => {
    it('is deterministic for a given random sequence and lands on open tiles', () => {
        const nav = new NavGrid(grid(['.#...', '.#...', '.....']).map);
        const seq = (values: number[]) => { let i = 0; return () => values[i++ % values.length]; };
        const a = { x: 0, y: 0 }, b = { x: 0, y: 0 };
        expect(nav.randomOpenNear(2.5, 1.5, 2, seq([0.1, 0.9, 0.7, 0.2]), a)).toBe(true);
        expect(nav.randomOpenNear(2.5, 1.5, 2, seq([0.1, 0.9, 0.7, 0.2]), b)).toBe(true);
        expect(a).toEqual(b);
        expect(nav.isOpen(Math.floor(a.x), Math.floor(a.y))).toBe(true);
    });

    it('gives up after a few misses', () => {
        const nav = new NavGrid(grid(['###', '#.#', '###']).map);
        expect(nav.randomOpenNear(1.5, 1.5, 1, () => 0, { x: 0, y: 0 })).toBe(false);
    });
});
