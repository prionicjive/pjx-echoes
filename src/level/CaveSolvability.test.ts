// Cave solvability guardrail (#135, audit BUG-1): gates are walls until their own switch is pressed. Strict rule
// per procgen cave: with EVERY gate closed the spawn reaches every switch, and once the player has pressed every
// switch they can reach (solveGates plays the game's rule), every exit is reachable. The generator does not
// enforce this yet (createExitGroups checks connectivity before stamping the gate rings), so a few seeds break
// it; they are pinned below as `it.fails` until the sanctuary redesign (#148, audit 8.7) makes placement strict.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCave, solveGates } from '../testing/caves';
import { parseAsciiRoom } from './AsciiRoom';

beforeAll(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterAll(() => vi.restoreAllMocks());

const DEPTHS = [1, 2, 3, 4, 5, 6, 7];
/** Fixed sweep, about a second in all. Re-measure with SOLVABILITY_SEEDS=500 (failures name their seed). */
const SEED_COUNT = Number(process.env.SOLVABILITY_SEEDS) || 12;
const SEEDS = Array.from({ length: SEED_COUNT }, (_, i) => `solv-${i}`);

/** The rule broken, per group, or [] for a solvable cave. */
function violations(seed: string, depth: number): string[] {
    const { map, skeleton } = buildCave(seed, depth);
    const solve = solveGates(map, skeleton);
    const out: string[] = [];
    skeleton.exitGroups.forEach((g, i) => {
        if (!solve.switchReachableAllClosed[i]) out.push(`switch ${i} at ${g.switchPosition?.x},${g.switchPosition?.y} is behind a closed gate`);
        if (!solve.exitReachable[i]) out.push(`exit ${i} at ${g.exitPosition.x},${g.exitPosition.y} is unreachable after every reachable switch`);
    });
    if (!solve.exitReachable.some(Boolean)) out.push('UNSOLVABLE: no exit is reachable');
    return out;
}

describe('cave solvability (gates closed until their switch is pressed)', () => {
    for (const depth of DEPTHS) {
        it(`depth ${depth}: ${SEED_COUNT} fixed seeds are solvable`, () => {
            const failures = SEEDS.flatMap(seed => violations(seed, depth).map(v => `${seed}@${depth}: ${v}`));
            expect(failures).toEqual([]);
        });
    }

    // Known failures (measured on solv-0..solv-499 x depths 1-7, see the #135 PR). Each one breaks the strict
    // rule today; when placement is fixed (#148) the `it.fails` starts failing: move the seed into the sweep.
    const KNOWN: Array<[seed: string, depth: number, shape: string]> = [
        ['solv-372', 3, "exit 0's gate ring plugs the only tunnel to switch 0 and exit 1: no exit reachable"],
        ['solv-300', 6, "the spawn sits inside exit 2's gate ring: all three switches are outside it"],
        ['solv-12', 4, 'a switch sits behind the other group\'s gates'],
        ['solv-129', 5, 'a switch sits behind another group\'s gates'],
    ];
    for (const [seed, depth, shape] of KNOWN) {
        it.fails(`KNOWN FAILURE (#135 / #148) ${seed}@${depth}: ${shape}`, () => {
            expect(violations(seed, depth)).toEqual([]);
        });
    }
    it('solv-372@3 is the one fully unsolvable cave found (no exit at all)', () => {
        expect(violations('solv-372', 3)).toContain('UNSOLVABLE: no exit is reachable');
    });
});

describe('solveGates', () => {
    const solve = (rows: string[]) => {
        const { map, skeleton } = parseAsciiRoom(rows, 0);
        return solveGates(map, skeleton);
    };
    it('treats closed gates as walls and opens a group when its switch is reached', () => {
        const r = solve(['#######', '#Ps.GE#', '#######']);
        expect(r.switchReachableAllClosed).toEqual([true]);
        expect(r.openOrder).toEqual([0]);
        expect(r.exitReachable).toEqual([true]);
    });
    it('a switch behind its own gate locks the exit', () => {
        const r = solve(['#######', '#P.GsE#', '#######']);
        expect(r.switchReachableAllClosed).toEqual([false]);
        expect(r.openOrder).toEqual([]);
        expect(r.exitReachable).toEqual([false]);
    });
    it('an ungated exit needs no switch', () => {
        const r = solve(['#####', '#PE.#', '#####']);
        expect(r.switchReachableAllClosed).toEqual([true]);
        expect(r.exitReachable).toEqual([true]);
    });
});
