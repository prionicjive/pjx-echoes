import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Config } from '../config/Config';
import { TutorialConfig } from '../config/TutorialConfig.ts';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import { parseAsciiRoom } from './AsciiRoom';
import { buildAsciiBlueprint, buildPracticeBlueprint, buildProcGenBlueprint, withoutStalkers, type BlueprintPhase, type LevelBlueprint } from './LevelBlueprint';
import { distinctColors } from '../utils/ColorMath';
import { isSolid } from '../utils/TileKind';

beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const CONTOUR = { tileSize: 1, ...Config.Contour };

function openTiles(bp: LevelBlueprint): string[] {
    const out: string[] = [];
    bp.map.forEach((row, y) => row.forEach((t, x) => { if (!isSolid(t)) out.push(`${x},${y}`); }));
    return out;
}

function placedPoints(bp: LevelBlueprint) {
    const s = bp.skeleton;
    return [
        s.playerSpawnPosition,
        ...s.exitGroups.flatMap(g => [g.exitPosition, ...g.gatesPositions, ...(g.switchPosition ? [g.switchPosition] : [])]),
        ...s.torchPositions, ...s.sentryPositions, ...s.stalkerPositions,
    ];
}

describe('buildProcGenBlueprint', () => {
    const { options } = resolveProcGenForDepth(3);

    it('is deterministic per seed and reports the seed it used', () => {
        const a = buildProcGenBlueprint(options, 'bp-det');
        expect(buildProcGenBlueprint(options, 'bp-det')).toEqual(a);
        expect(a.seed).toBe('bp-det');
        expect(buildProcGenBlueprint(options, 'bp-other').map).not.toEqual(a.map);
    });

    it('falls back to options.seed, then to a random seed', () => {
        expect(buildProcGenBlueprint({ ...options, seed: 'from-options' }).seed).toBe('from-options');
        const random = buildProcGenBlueprint({ ...options, seed: undefined });
        expect(random.seed).toMatch(/^[0-9a-z]+$/);
        expect(buildProcGenBlueprint(options, random.seed)).toEqual(random);
    });

    it('openSpaces is the full pre-placement open set: every open tile, including every placed entity', () => {
        const bp = buildProcGenBlueprint(options, 'bp-open');
        expect(new Set(bp.openSpaces)).toEqual(new Set(openTiles(bp)));
        expect(bp.openSpaces).toHaveLength(new Set(bp.openSpaces).size);
        const open = new Set(bp.openSpaces);
        for (const p of placedPoints(bp)) expect(open.has(`${p.x},${p.y}`), `${p.x},${p.y}`).toBe(true);
    });

    it('places every entity on its own tile', () => {
        const keys = placedPoints(buildProcGenBlueprint(options, 'bp-unique')).map(p => `${p.x},${p.y}`);
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('places Stalkers far from the spawn, never inside a gated square (D2-D7, both golden seeds)', () => {
        let placed = 0;
        for (const seed of ['echoes-5', 'alpha']) {
            for (let depth = 2; depth <= 7; depth++) {
                const resolved = resolveProcGenForDepth(depth).options;
                const s = buildProcGenBlueprint(resolved, seed).skeleton;
                expect(s.stalkerPositions.length).toBeLessThanOrEqual(resolved.stalkerCount!);
                for (const p of s.stalkerPositions) {
                    placed++;
                    const d = Math.hypot(p.x - s.playerSpawnPosition.x, p.y - s.playerSpawnPosition.y);
                    expect(d).toBeGreaterThanOrEqual(resolved.minDistanceBetweenPlayerSpawnAndStalker);
                    for (const g of s.exitGroups) {
                        const chebyshev = Math.max(Math.abs(p.x - g.exitPosition.x), Math.abs(p.y - g.exitPosition.y));
                        expect(chebyshev, `${seed} d${depth} ${p.x},${p.y}`).toBeGreaterThan(resolved.radiusAroundExitForGates);
                    }
                }
            }
        }
        expect(placed).toBeGreaterThan(10);
    });

    it('skips a Stalker rather than place it near the spawn when no tile is far enough', () => {
        const s = buildProcGenBlueprint({ ...options, minDistanceBetweenPlayerSpawnAndStalker: 1e4, stalkerCount: 3 }, 'bp-far').skeleton;
        expect(s.stalkerPositions).toEqual([]);
    });

    it('builds the production contours from its map', () => {
        const bp = buildProcGenBlueprint(options, 'bp-contours');
        expect(bp.contours).toEqual(buildCaveContours(bp.map, CONTOUR));
        expect(bp.skeleton.dimensions).toEqual({ width: bp.map[0].length, height: bp.map.length });
    });

    // Each of these caves gave two exit groups the same color while distinctColors() listed 0x00B8D4 twice
    it.each([['scan-18', 5], ['scan-22', 5], ['scan-25', 6], ['scan-47', 6], ['scan-54', 4]] as const)(
        'exit groups get distinct colors (%s depth %i)', (seed, depth) => {
            const colors = buildProcGenBlueprint(resolveProcGenForDepth(depth).options, seed).skeleton.exitGroups.map(g => g.color);
            expect(colors.length).toBeGreaterThan(1);
            expect(new Set(colors).size).toBe(colors.length);
        });

    it('reports phases map -> contours -> map (placement), matching the ?debug overlay build buckets', () => {
        const phases: BlueprintPhase[] = [];
        buildProcGenBlueprint(options, 'bp-phases', p => phases.push(p));
        expect(phases).toEqual(['map', 'contours', 'map']);
    });
});

describe('buildPracticeBlueprint', () => {
    it('uses the configured gate color and the 1-based practice-N seed', () => {
        TutorialConfig.rooms.forEach((room, i) => {
            const phases: BlueprintPhase[] = [];
            expect(buildPracticeBlueprint(i, p => phases.push(p)))
                .toEqual(buildAsciiBlueprint(room.rows, distinctColors()[TutorialConfig.gateColorIndex], `practice-${i + 1}`));
            expect(phases).toEqual(['map', 'contours']);
        });
    });
    it('throws for a room that does not exist', () => {
        expect(() => buildPracticeBlueprint(TutorialConfig.rooms.length)).toThrow(/No practice room/);
    });
});

describe('buildAsciiBlueprint', () => {
    TutorialConfig.rooms.forEach((room, i) => {
        it(`room ${i + 1} matches parseAsciiRoom and carries the given seed`, () => {
            const phases: BlueprintPhase[] = [];
            const bp = buildAsciiBlueprint(room.rows, 0x448aff, `practice-${i + 1}`, p => phases.push(p));
            const { map, skeleton } = parseAsciiRoom(room.rows, 0x448aff);
            expect(bp.seed).toBe(`practice-${i + 1}`);
            expect(bp.map).toEqual(map);
            expect(bp.skeleton).toEqual(skeleton);
            expect(bp.openSpaces).toEqual(openTiles(bp));
            expect(bp.contours).toEqual(buildCaveContours(map, CONTOUR));
            expect(phases).toEqual(['map', 'contours']);
        });
    });
});

describe('withoutStalkers (Wander Mode)', () => {
    it('drops only the Stalkers: same seed, map and every other placement', () => {
        const { options } = resolveProcGenForDepth(6);
        const cave = buildProcGenBlueprint(options, 'wander-1');
        expect(cave.skeleton.stalkerPositions.length).toBeGreaterThan(0);
        const wander = withoutStalkers(cave);
        expect(wander.skeleton.stalkerPositions).toEqual([]);
        expect({ ...wander.skeleton, stalkerPositions: cave.skeleton.stalkerPositions }).toEqual(cave.skeleton);
        expect(wander.seed).toBe(cave.seed);
        expect(wander.map).toBe(cave.map);
        expect(cave.skeleton.stalkerPositions.length).toBeGreaterThan(0); // the original is untouched
    });
});
