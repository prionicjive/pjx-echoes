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
        out.push(`warnings: exit ${warnings.filter(w => w.includes('Exit')).length}, switch ${warnings.filter(w => w.includes('Switch')).length}`);
        expect(out).toMatchInlineSnapshot(`
          [
            "no far tiles (any-tile pool): 1b002dfbf786 8c1b2399f358 43ac98b5417b",
            "exit fallback (spliced): da72ca77aa35 2e775e2b1fae 896c7d32ec75",
            "switch fallbacks: e0c8e9233f0a aeb806d92b6a f2b623869be1",
            "pool exhausted: 8b6fa3c99a2f ea85624bb52a 8519787b6f50",
            "fractional distances: b3fe69198896 382654b1d503 c2efa7be0732",
            "warnings: exit 9, switch 4",
          ]
        `);
    });
});
