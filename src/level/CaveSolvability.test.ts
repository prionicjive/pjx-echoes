// Cave solvability guardrail (#135, audit BUG-1): gates are walls until their own switch is pressed. Strict rule
// per procgen cave: with EVERY gate closed the spawn reaches every switch, and once the player has pressed every
// switch they can reach (solveGates plays the game's rule), every exit is reachable. LevelBlueprint enforces it by
// re-rolling exit placement when `isStrictlySolvable` fails; this sweep guards that from future generator changes
// (the sanctuary redesign, #148, audit 8.7, must keep it).
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCave } from '../testing/caves';
import { solveGates } from './GateSolve';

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

    // Seeds that failed before LevelBlueprint re-rolled unsolvable placements (measured on solv-0..solv-499 x
    // depths 1-7 in #163). Pinned so the re-roll keeps covering each failure shape.
    const FIXED: Array<[seed: string, depth: number, shape: string]> = [
        ['solv-372', 3, "exit 0's gate ring plugged the only tunnel to switch 0 and exit 1: no exit reachable"],
        ['solv-300', 6, "the spawn sat inside exit 2's gate ring with all three switches outside it"],
        ['solv-12', 4, "a switch sat behind the other group's gates"],
        ['solv-129', 5, "a switch sat behind another group's gates"],
    ];
    for (const [seed, depth, shape] of FIXED) {
        it(`${seed}@${depth} is solvable after the re-roll (was: ${shape})`, () => {
            expect(violations(seed, depth)).toEqual([]);
        });
    }
});
