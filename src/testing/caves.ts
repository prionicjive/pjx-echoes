// Test-only helpers: build a procedural cave exactly the way LevelUtils.createProcGenLevel does, minus PIXI/physics.
import { Config } from '../config/Config';
import { PracticeConfig } from '../config/PracticeConfig';
import { parseAsciiRoom } from '../level/AsciiRoom';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import { MapUtils } from '../utils/MapUtils';
import { createMergedEdgesFromTilemap } from './blockyEdges';
import { LevelUtils } from '../utils/LevelUtils';
import { RandomGenerator } from '../utils/RandomGenerator';
import { ColorUtils } from '../utils/ColorUtils';
import type { Point } from '../utils/types';
import { isSolid, type TileMap } from '../level/TileKind';

const cache = new Map<string, ReturnType<typeof buildCaveUncached>>();

/** Memoised (generation is deterministic, and the sweeps revisit the same caves). Treat results as read-only. */
export function buildCave(seed: string, depth: number) {
    const key = `${seed}@${depth}`;
    let cave = cache.get(key);
    if (!cave) cache.set(key, cave = buildCaveUncached(seed, depth));
    return cave;
}

/** `openSpaces` is the reachable open-tile list before placement consumed it; `edges` are the blocky reference edges. */
export function buildCaveUncached(seed: string, depth: number) {
    const { options } = resolveProcGenForDepth(depth);
    const rng = new RandomGenerator(seed);
    const walk = options.MapGeneration.Options;
    const { map, openSpaces } = MapUtils.generateFromDrunkardsWalkWithSmoothing(
        options.Dimensions.width, options.Dimensions.height,
        walk.percentOpen, walk.maxWalkers, walk.walkerLifetime, walk.smoothingSteps, rng,
    );
    const allOpenSpaces = [...openSpaces];
    const contours = buildCaveContours(map, { tileSize: 1, ...Config.Contour });
    const edges = createMergedEdgesFromTilemap(map);
    const skeleton = LevelUtils.createLevelSkeletonFromProcGenMap(map, openSpaces, options, rng);
    return { seed: rng.seed, map, openSpaces: allOpenSpaces as readonly string[], contours, edges, skeleton };
}

/** Practice room `index` (0-based) built the way the game builds it (production gate colour, rounded contours). */
export function buildPracticeRoom(index: number) {
    const { map, skeleton } = parseAsciiRoom(PracticeConfig.rooms[index].rows, ColorUtils.getDistinctColors()[PracticeConfig.gateColorIndex]);
    const openSpaces: string[] = [];
    map.forEach((row, y) => row.forEach((tile, x) => { if (!isSolid(tile)) openSpaces.push(`${x},${y}`); }));
    const contours = buildCaveContours(map, { tileSize: 1, ...Config.Contour });
    return { seed: `practice-${index + 1}`, map, openSpaces: openSpaces as readonly string[], contours, skeleton };
}

/** Flood fill over open tiles (gates/switches/exits are all open tiles). */
export function reachableFrom(map: TileMap, start: Point): Set<string> {
    const seen = new Set<string>([`${start.x},${start.y}`]);
    const stack = [start];
    while (stack.length) {
        const { x, y } = stack.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            const tile = map[ny]?.[nx];
            if (tile === undefined || isSolid(tile)) continue;
            const key = `${nx},${ny}`;
            if (seen.has(key)) continue;
            seen.add(key);
            stack.push({ x: nx, y: ny });
        }
    }
    return seen;
}
