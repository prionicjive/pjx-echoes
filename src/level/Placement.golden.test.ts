// Golden pin of procgen placement on the paths the depth goldens rarely reach: no far tiles, exit and switch
// fallbacks, an exhausted pool, fractional distance boundaries. Hashes the LevelSkeleton, so any change in RNG
// draws or tile choice fails. Exit group colours are left out of the hash: placement only, and past the
// `distinctColors()` palette (3) a colour comes from Math.random.
// If placement changes ON PURPOSE, review the diff and run `npx vitest run -u`.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import { buildProcGenBlueprint } from './LevelBlueprint';

let warnings: string[] = [];
beforeAll(() => { vi.spyOn(console, 'warn').mockImplementation((m: string) => { warnings.push(m); }); });
afterAll(() => vi.restoreAllMocks());

const base = resolveProcGenForDepth(6).options;
const CASES = {
    'no far tiles (any-tile pool)': { ...base, minDistanceBetweenPlayerSpawnAndExit: 1e4 },
    'exit fallback (spliced)': { ...base, minDistanceBetweenExits: 1e4, numExits: 4 },
    'switch fallbacks': { ...base, minDistanceBetweenSwitchAndExit: 1e4, radiusAroundExitForGates: 30 },
    'pool exhausted': { ...base, torchCount: 1e5 },
    'fractional distances': { ...base, minDistanceBetweenPlayerSpawnAndExit: 12.5, minDistanceBetweenSwitchAndExit: 7.5 },
};

/** JSON.stringify replacer: drops exit group colours (not placement; see the header). */
const withoutColor = (key: string, value: unknown) => (key === 'color' ? undefined : value);

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 12);

describe('placement golden pin (fallback and edge paths)', () => {
    it('matches the pinned skeletons', () => {
        warnings = [];
        const out = Object.entries(CASES).map(([label, options]) =>
            `${label}: ${['a', 'b', 'c'].map(s => hash(JSON.stringify(buildProcGenBlueprint(options, `placement-${s}`).skeleton, withoutColor))).join(' ')}`);
        out.push(`warnings: exit ${warnings.filter(w => w.includes('Exit')).length}, switch ${warnings.filter(w => w.includes('Switch')).length}, re-roll ${warnings.filter(w => w.includes('re-roll')).length}`);
        expect(out).toMatchInlineSnapshot(`
          [
            "no far tiles (any-tile pool): 4e8e7a2b61ba 4cca8dfe3461 9a8208f29603",
            "exit fallback (spliced): fc1bfa81148e f2c61b478a09 85e538ba0d29",
            "switch fallbacks: 89192a0a48ba 8428b7734f59 5e863c4115f9",
            "pool exhausted: c8ef449d9fa7 849e5950d29a 02b8e5b31dc1",
            "fractional distances: 00a141f6b73e 484eceacbeaf 528185a887dd",
            "warnings: exit 9, switch 6, re-roll 1",
          ]
        `);
    });
});
