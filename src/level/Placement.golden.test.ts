// Golden pin of procgen placement on the paths the depth goldens rarely reach: no far tiles, exit and switch
// fallbacks, an exhausted pool, fractional distance boundaries. Hashes the LevelSkeleton, so any change in RNG
// draws or tile choice fails. (Palette exhaustion is left out: past 16 exits the colour comes from Math.random.)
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

const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 12);

describe('placement golden pin (fallback and edge paths)', () => {
    it('matches the pinned skeletons', () => {
        warnings = [];
        const out = Object.entries(CASES).map(([label, options]) =>
            `${label}: ${['a', 'b', 'c'].map(s => hash(JSON.stringify(buildProcGenBlueprint(options, `placement-${s}`).skeleton))).join(' ')}`);
        out.push(`warnings: exit ${warnings.filter(w => w.includes('Exit')).length}, switch ${warnings.filter(w => w.includes('Switch')).length}, re-roll ${warnings.filter(w => w.includes('re-roll')).length}`);
        expect(out).toMatchInlineSnapshot(`
          [
            "no far tiles (any-tile pool): f789df19a90a 5b8ff4470884 cbb7805b45a2",
            "exit fallback (spliced): 9dc8525ef802 0a8117d2208a 29a6b9c63ae6",
            "switch fallbacks: b396edcce9ba 98a18beccc75 e4ee0157ac49",
            "pool exhausted: 8b6fa3c99a2f ea85624bb52a 8519787b6f50",
            "fractional distances: 23b71b90e8f6 74c88d1d4a15 ef9588b19091",
            "warnings: exit 9, switch 6, re-roll 1",
          ]
        `);
    });
});
