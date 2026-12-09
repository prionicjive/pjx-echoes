import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCave } from '../testing/caves';
import { parseAsciiRoom } from './AsciiRoom';
import { isStrictlySolvable, solveGates } from './GateSolve';

beforeAll(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterAll(() => vi.restoreAllMocks());

const room = (rows: string[]) => parseAsciiRoom(rows, 0);
const strictBySolve = (...args: Parameters<typeof solveGates>) => {
    const s = solveGates(...args);
    return s.switchReachableAllClosed.every(Boolean) && s.exitReachable.every(Boolean);
};

describe('solveGates', () => {
    it('treats closed gates as walls and opens a group when its switch is reached', () => {
        const { map, skeleton } = room(['#######', '#Ps.GE#', '#######']);
        const r = solveGates(map, skeleton);
        expect(r.switchReachableAllClosed).toEqual([true]);
        expect(r.openOrder).toEqual([0]);
        expect(r.exitReachable).toEqual([true]);
    });
    it('a switch behind its own gate locks the exit', () => {
        const { map, skeleton } = room(['#######', '#P.GsE#', '#######']);
        const r = solveGates(map, skeleton);
        expect(r.switchReachableAllClosed).toEqual([false]);
        expect(r.openOrder).toEqual([]);
        expect(r.exitReachable).toEqual([false]);
    });
    it('an ungated exit needs no switch', () => {
        const { map, skeleton } = room(['#####', '#PE.#', '#####']);
        expect(solveGates(map, skeleton).exitReachable).toEqual([true]);
    });
});

describe('isStrictlySolvable', () => {
    it('agrees with solveGates on the ASCII cases', () => {
        for (const rows of [['#######', '#Ps.GE#', '#######'], ['#######', '#P.GsE#', '#######'], ['#####', '#PE.#', '#####']]) {
            const { map, skeleton } = room(rows);
            expect(isStrictlySolvable(map, skeleton), rows.join('/')).toBe(strictBySolve(map, skeleton));
        }
    });
    it('agrees with solveGates on procgen caves, including hand-broken ones', () => {
        for (let depth = 1; depth <= 6; depth++) {
            const { map, skeleton } = buildCave('gate-solve', depth);
            expect(isStrictlySolvable(map, skeleton)).toBe(true);
            expect(strictBySolve(map, skeleton)).toBe(true);
            // Cage the spawn: a ring of gates from group 0 around it breaks both answers the same way
            const { x, y } = skeleton.playerSpawnPosition;
            const ring = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
            const caged = { ...skeleton, exitGroups: skeleton.exitGroups.map((g, i) => i === 0 ? { ...g, gatesPositions: [...g.gatesPositions, ...ring] } : g) };
            expect(isStrictlySolvable(map, caged)).toBe(strictBySolve(map, caged));
        }
    });
});
