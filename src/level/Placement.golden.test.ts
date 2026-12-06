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
            "no far tiles (any-tile pool): 2f05e5a29b7c 6ff8ccd01a2f 7184aadc96c6",
            "exit fallback (spliced): 6b8ce2428309 f67bdabf3f8f f0f7e0ab766d",
            "switch fallbacks: bb96e536e143 e95dbb84569e c2fa90ee4811",
            "pool exhausted: 1b2df0d91e03 b699971a9f9f e88c941fe60d",
            "fractional distances: bce0d7125657 de23effe0bd4 8e5e4576731e",
            "warnings: exit 9, switch 4",
          ]
        `);
    });
});
