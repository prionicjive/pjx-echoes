// Test-only helpers: build caves through the real pure builders (level/LevelBlueprint), so tests and the game
// share one generation pipeline. Only the blocky reference `edges` are test-specific.
import { PracticeConfig } from '../config/PracticeConfig';
import { buildAsciiBlueprint, buildProcGenBlueprint } from '../level/LevelBlueprint';
import { isSolid, type TileMap } from '../level/TileKind';
import { distinctColors } from '../utils/ColorMath';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import type { Point } from '../utils/types';
import { createMergedEdgesFromTilemap } from './blockyEdges';

const cache = new Map<string, ReturnType<typeof buildCaveUncached>>();

/** Memoised (generation is deterministic, and the sweeps revisit the same caves). Treat results as read-only. */
export function buildCave(seed: string, depth: number) {
    const key = `${seed}@${depth}`;
    let cave = cache.get(key);
    if (!cave) cache.set(key, cave = buildCaveUncached(seed, depth));
    return cave;
}

/** The depth-scaled procgen blueprint plus the blocky reference `edges` (testing/blockyEdges). */
export function buildCaveUncached(seed: string, depth: number) {
    const blueprint = buildProcGenBlueprint(resolveProcGenForDepth(depth).options, seed);
    return { ...blueprint, edges: createMergedEdgesFromTilemap(blueprint.map) };
}

/** Practice room `index` (0-based) built the way the game builds it (production gate colour and seed label). */
export function buildPracticeRoom(index: number) {
    return buildAsciiBlueprint(PracticeConfig.rooms[index].rows, distinctColors()[PracticeConfig.gateColorIndex], `practice-${index + 1}`);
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
