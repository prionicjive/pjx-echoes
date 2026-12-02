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
            "no far tiles (any-tile pool): ea2ca518064f 3f805b8ad90a c550fc78a7bb",
            "exit fallback (spliced): 0eaaba391655 11939a124831 b88c11918e7f",
            "switch fallbacks: 9daf56b0a38d 4cc635d6edc0 9d711b9c73af",
            "pool exhausted: 01b6c8d55d1b 9a25435e8486 e4831bdf97e3",
            "fractional distances: 61d512259797 17f3d15adaa6 658ac2206c1e",
            "warnings: exit 9, switch 4",
          ]
        `);
    });
});
