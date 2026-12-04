import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import { buildCave, buildCaveUncached, reachableFrom } from '../testing/caves';
import { createMergedEdgesFromTilemap } from '../testing/blockyEdges';
import type { Segment } from './types';
import type { TileMap } from './TileKind';

beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const PINNED: Array<[string, number]> = [['echoes-5', 1], ['echoes-5', 3], ['alpha', 6], ['beta', 12]];
const SWEEP_SEEDS = Array.from({ length: 10 }, (_, i) => `sweep-${i}`);
const SWEEP_DEPTHS = [1, 2, 4, 6, 10];

/** Compact, reviewable fingerprint of a cave. Update the snapshots deliberately if generation changes. */
function fingerprint(seed: string, depth: number, fresh = false) {
    const { skeleton, edges, map } = (fresh ? buildCaveUncached : buildCave)(seed, depth);
    return {
        size: `${map[0].length}x${map.length}`,
        spawn: skeleton.playerSpawnPosition,
        exits: skeleton.exitGroups.map(g => ({ exit: g.exitPosition, switch: g.switchPosition, gates: g.gatesPositions.length })),
        torches: skeleton.torchPositions.length,
        antis: skeleton.antiPositions.length,
        sentries: skeleton.sentryPositions.length,
        edges: edges.length,
    };
}

describe('cave determinism (golden pins)', () => {
    it.each(PINNED)('seed %s depth %i is stable across runs', (seed, depth) => {
        expect(fingerprint(seed, depth, true)).toEqual(fingerprint(seed, depth, true));
    });

    it('echoes-5 depth 1', () => { expect(fingerprint('echoes-5', 1)).toMatchInlineSnapshot(`
      {
        "antis": 1,
        "edges": 332,
        "exits": [
          {
            "exit": {
              "x": 10,
              "y": 15,
            },
            "gates": 16,
            "switch": {
              "x": 31,
              "y": 9,
            },
          },
        ],
        "sentries": 7,
        "size": "48x48",
        "spawn": {
          "x": 39,
          "y": 21,
        },
        "torches": 3,
      }
    `); });
    it('echoes-5 depth 3', () => { expect(fingerprint('echoes-5', 3)).toMatchInlineSnapshot(`
      {
        "antis": 2,
        "edges": 502,
        "exits": [
          {
            "exit": {
              "x": 9,
              "y": 47,
            },
            "gates": 16,
            "switch": {
              "x": 24,
              "y": 22,
            },
          },
          {
            "exit": {
              "x": 59,
              "y": 17,
            },
            "gates": 13,
            "switch": {
              "x": 35,
              "y": 40,
            },
          },
        ],
        "sentries": 12,
        "size": "64x64",
        "spawn": {
          "x": 26,
          "y": 8,
        },
        "torches": 4,
      }
    `); });
    it('alpha depth 6', () => { expect(fingerprint('alpha', 6)).toMatchInlineSnapshot(`
      {
        "antis": 4,
        "edges": 1246,
        "exits": [
          {
            "exit": {
              "x": 4,
              "y": 40,
            },
            "gates": 18,
            "switch": {
              "x": 48,
              "y": 4,
            },
          },
          {
            "exit": {
              "x": 7,
              "y": 4,
            },
            "gates": 11,
            "switch": {
              "x": 4,
              "y": 61,
            },
          },
          {
            "exit": {
              "x": 64,
              "y": 7,
            },
            "gates": 23,
            "switch": {
              "x": 93,
              "y": 33,
            },
          },
        ],
        "sentries": 20,
        "size": "96x96",
        "spawn": {
          "x": 51,
          "y": 89,
        },
        "torches": 5,
      }
    `); });
    it('beta depth 12', () => { expect(fingerprint('beta', 12)).toMatchInlineSnapshot(`
      {
        "antis": 4,
        "edges": 1322,
        "exits": [
          {
            "exit": {
              "x": 53,
              "y": 42,
            },
            "gates": 17,
            "switch": {
              "x": 7,
              "y": 75,
            },
          },
          {
            "exit": {
              "x": 76,
              "y": 6,
            },
            "gates": 17,
            "switch": {
              "x": 41,
              "y": 37,
            },
          },
          {
            "exit": {
              "x": 86,
              "y": 69,
            },
            "gates": 15,
            "switch": {
              "x": 76,
              "y": 20,
            },
          },
        ],
        "sentries": 20,
        "size": "96x96",
        "spawn": {
          "x": 3,
          "y": 63,
        },
        "torches": 5,
      }
    `); });

    it('different seeds give different caves', () => {
        expect(fingerprint('alpha', 6)).not.toEqual(fingerprint('beta', 6));
    });
});

describe('cave connectivity', () => {
    for (const depth of SWEEP_DEPTHS) {
        it(`spawn reaches every exit, switch and gate at depth ${depth}`, () => {
            for (const seed of SWEEP_SEEDS) {
                const { map, skeleton } = buildCave(seed, depth);
                const reach = reachableFrom(map, skeleton.playerSpawnPosition);
                const must = skeleton.exitGroups.flatMap(g => [g.exitPosition, g.switchPosition, ...g.gatesPositions]);
                expect(skeleton.exitGroups.length, `${seed}@${depth} has no exits`).toBeGreaterThan(0);
                for (const p of must) {
                    if (!p) continue;
                    expect(reach.has(`${p.x},${p.y}`), `${seed}@${depth}: ${p.x},${p.y} unreachable from spawn`).toBe(true);
                }
            }
        });
    }
});

/**
 * KNOWN QUIRK (pre-existing): createMergedEdgesFromTilemap always emits two zero-length segments, at
 * (width, 0) and (0, height) (the run state machine opens and closes a run on the same boundary tile).
 * They are harmless to raycasting (zero-length segments are skipped) but this helper pins that they are
 * the ONLY degenerate edges. If the geometry overhaul removes them, delete this helper and its test.
 */
function withoutKnownDegenerates(edges: Segment[], map: number[][]) {
    const degenerate = edges.filter(e => e.a.x === e.b.x && e.a.y === e.b.y);
    expect(degenerate.map(e => `${e.a.x},${e.a.y}`).sort()).toEqual([`0,${map.length}`, `${map[0].length},0`].sort());
    return edges.filter(e => !(e.a.x === e.b.x && e.a.y === e.b.y));
}

describe('merged wall edges', () => {
    for (const depth of SWEEP_DEPTHS) {
        it(`form closed, non-degenerate shapes at depth ${depth}`, () => {
            for (const seed of SWEEP_SEEDS) {
                const { edges: all, map } = buildCave(seed, depth);
                const edges = withoutKnownDegenerates(all, map);
                expect(edges.length).toBeGreaterThan(0);
                const degree = new Map<string, number>();
                for (const { a, b } of edges) {
                    expect(a.x === b.x || a.y === b.y, `${seed}@${depth}: diagonal edge`).toBe(true);
                    expect(Math.hypot(b.x - a.x, b.y - a.y), `${seed}@${depth}: zero-length edge`).toBeGreaterThan(0);
                    for (const p of [a, b]) degree.set(`${p.x},${p.y}`, (degree.get(`${p.x},${p.y}`) ?? 0) + 1);
                }
                // Every vertex, bottom row and right column included: out-of-bounds counts as wall on all four sides
                for (const [key, d] of degree) {
                    expect(d % 2, `${seed}@${depth}: open end at ${key} (degree ${d})`).toBe(0);
                }
            }
        });
    }

    it('a single open tile in a wall box yields a closed 4-edge square', () => {
        const map: TileMap = [[1, 1, 1], [1, 0, 1], [1, 1, 1]];
        expect(withoutKnownDegenerates(createMergedEdgesFromTilemap(map), map)).toHaveLength(4);
    });

    it('open tiles on the bottom row and right column get closing edges (sweep-4 @ depth 4 touches the bottom border)', () => {
        const { edges, map } = buildCave('sweep-4', 4);
        const degree = new Map<string, number>();
        for (const { a, b } of edges) for (const p of [a, b]) degree.set(`${p.x},${p.y}`, (degree.get(`${p.x},${p.y}`) ?? 0) + 1);
        const onBottomOrRight = (key: string) => {
            const [x, y] = key.split(',').map(Number);
            return x === map[0].length || y === map.length;
        };
        const border = [...degree].filter(([key]) => onBottomOrRight(key));
        expect(border.length, 'the cave must actually touch the bottom/right border').toBeGreaterThan(0);
        for (const [key, d] of border) expect(d % 2, `open end at ${key}`).toBe(0);
    });

    it('a single open tile in the bottom-right corner is closed on all four sides', () => {
        const map: TileMap = [[1, 1, 1], [1, 1, 0]];
        const edges = withoutKnownDegenerates(createMergedEdgesFromTilemap(map), map);
        expect(edges).toHaveLength(4);
        const keys = edges.map(({ a, b }) => `${a.x},${a.y}-${b.x},${b.y}`).sort();
        expect(keys).toEqual(['2,1-2,2', '2,1-3,1', '2,2-3,2', '3,1-3,2']);
    });
});
