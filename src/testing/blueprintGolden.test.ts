// Golden pin of "what is this cave?": per (seed, depth) and per Practice room, hashes of the tile map, the
// pre-placement open tiles, the LevelSkeleton and the contour edges, plus the raw contour stats. Proves that
// refactors of the generation pipeline leave RNG consumption and output identical. Edge coordinates are
// quantised to 1e-9 so a 1-ulp libm difference between Node versions (local vs CI) cannot flip the hash.
// If generation changes ON PURPOSE, review the diff and run `npx vitest run -u`.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildCaveUncached, buildPracticeRoom } from './caves';

beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const q = (v: number) => Math.round(v * 1e9);
const hash = (value: string) => createHash('sha256').update(value).digest('hex').slice(0, 12);

interface CaveLike {
    seed: string;
    map: readonly (readonly number[])[];
    openSpaces: readonly string[];
    skeleton: object;
    contours: { edges: readonly { a: { x: number; y: number }; b: { x: number; y: number } }[]; stats: { loopCount: number; lineCount: number; arcCount: number; edgeCount: number } };
}

function line(label: string, cave: CaveLike): string {
    const { loopCount, lineCount, arcCount, edgeCount } = cave.contours.stats;
    return [
        label,
        `seed=${cave.seed}`,
        `${cave.map[0].length}x${cave.map.length}`,
        `map=${hash(cave.map.map(row => row.join('')).join('\n'))}`,
        `open=${cave.openSpaces.length}:${hash(cave.openSpaces.join(';'))}`,
        `skel=${hash(JSON.stringify(cave.skeleton))}`,
        `edges=${hash(cave.contours.edges.map(e => `${q(e.a.x)},${q(e.a.y)},${q(e.b.x)},${q(e.b.y)}`).join(';'))}`,
        `loops=${loopCount} lines=${lineCount} arcs=${arcCount} edgeCount=${edgeCount}`,
    ].join(' ');
}

const DEPTHS = [1, 2, 3, 4, 5, 6, 7];

describe('level blueprint golden pin', () => {
    it('echoes-5, depths 1-7', () => {
        expect(DEPTHS.map(d => line(`d${d}`, buildCaveUncached('echoes-5', d)))).toMatchInlineSnapshot(`
          [
            "d1 seed=echoes-5 48x48 map=b2a5f12c286f open=1664:4c91503bfb5d skel=6e19c51c1ef2 edges=37d4eb69e9ac loops=9 lines=330 arcs=330 edgeCount=1650",
            "d2 seed=echoes-5 56x56 map=c6058859a352 open=2230:ce81b8a3d55c skel=c0f51b74a332 edges=dbfffc3781dc loops=13 lines=380 arcs=380 edgeCount=1900",
            "d3 seed=echoes-5 64x64 map=1f025935e815 open=2963:38ae2aad529b skel=3ec9b0d67900 edges=ff3335c75d97 loops=14 lines=502 arcs=502 edgeCount=2510",
            "d4 seed=echoes-5 74x74 map=b7ce49b63f86 open=3866:8a314b065354 skel=c8543917d873 edges=3223a1a11190 loops=20 lines=632 arcs=632 edgeCount=3160",
            "d5 seed=echoes-5 86x86 map=2a5a9c2a5ee0 open=5148:ebb66daaec99 skel=acf223d080a7 edges=5a93dd147760 loops=26 lines=1000 arcs=1000 edgeCount=5000",
            "d6 seed=echoes-5 96x96 map=f55abef19dcc open=6381:a1ec0079f936 skel=41e324b2fee7 edges=9f02631a491b loops=41 lines=1226 arcs=1226 edgeCount=6130",
            "d7 seed=echoes-5 96x96 map=f55abef19dcc open=6381:a1ec0079f936 skel=41e324b2fee7 edges=9f02631a491b loops=41 lines=1226 arcs=1226 edgeCount=6130",
          ]
        `);
    });
    it('alpha, depths 1-7', () => {
        expect(DEPTHS.map(d => line(`d${d}`, buildCaveUncached('alpha', d)))).toMatchInlineSnapshot(`
          [
            "d1 seed=alpha 48x48 map=9fb8204e6b53 open=1668:3f9e7f2accb0 skel=4d7dd992d502 edges=b034001fd148 loops=8 lines=316 arcs=316 edgeCount=1580",
            "d2 seed=alpha 56x56 map=647ff403db21 open=2250:edc46b021bf5 skel=9d1fe90a0124 edges=9d3cec02e7b4 loops=12 lines=412 arcs=412 edgeCount=2060",
            "d3 seed=alpha 64x64 map=b9fd0616dc13 open=2905:d5d15879ec78 skel=f70c2c189f3b edges=63f4a0a4c964 loops=17 lines=480 arcs=480 edgeCount=2400",
            "d4 seed=alpha 74x74 map=6241f554e716 open=3823:6223a1d03521 skel=623d4c848a3e edges=935b412971a2 loops=20 lines=680 arcs=680 edgeCount=3400",
            "d5 seed=alpha 86x86 map=0d2e8c2d4083 open=5156:67323194b6d0 skel=a77c441ecdbf edges=b604addc7004 loops=28 lines=1022 arcs=1022 edgeCount=5110",
            "d6 seed=alpha 96x96 map=e7d0715eb35a open=6296:fe56466a92a2 skel=feb4aa9d569b edges=62992321a9a0 loops=36 lines=1250 arcs=1250 edgeCount=6250",
            "d7 seed=alpha 96x96 map=e7d0715eb35a open=6296:fe56466a92a2 skel=feb4aa9d569b edges=62992321a9a0 loops=36 lines=1250 arcs=1250 edgeCount=6250",
          ]
        `);
    });
    it('practice rooms 1-3', () => {
        expect([0, 1, 2].map(i => line(`room${i + 1}`, buildPracticeRoom(i)))).toMatchInlineSnapshot(`
          [
            "room1 seed=practice-1 30x7 map=aae4a2c9ef9f open=112:6a2b00f084e7 skel=0f7268f7d2a2 edges=9566366d6acb loops=1 lines=12 arcs=12 edgeCount=60",
            "room2 seed=practice-2 30x9 map=f67e076bd5fa open=141:188dff61d72c skel=5c8dcfbfc2c4 edges=38d13fa000cb loops=1 lines=14 arcs=14 edgeCount=70",
            "room3 seed=practice-3 32x14 map=157dfb2d977c open=249:4f3721c0657f skel=2d3116a24e8f edges=389681734ae1 loops=1 lines=26 arcs=26 edgeCount=130",
          ]
        `);
    });
});
