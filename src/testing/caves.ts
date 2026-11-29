// Test-only helpers: build a procedural cave exactly the way LevelUtils.createProcGenLevel does, minus PIXI/physics.
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import { MapUtils } from '../utils/MapUtils';
import { LevelUtils } from '../utils/LevelUtils';
import { RandomGenerator } from '../utils/RandomGenerator';
import type { DrunkardsWalkWithSmoothingOptions } from '../config/ProcGenLevelsConfig';
import type { Point } from '../utils/types';

const cache = new Map<string, ReturnType<typeof buildCaveUncached>>();

/** Memoised (generation is deterministic, and the sweeps revisit the same caves). Treat results as read-only. */
export function buildCave(seed: string, depth: number) {
    const key = `${seed}@${depth}`;
    let cave = cache.get(key);
    if (!cave) cache.set(key, cave = buildCaveUncached(seed, depth));
    return cave;
}

export function buildCaveUncached(seed: string, depth: number) {
    const { options } = resolveProcGenForDepth(depth);
    const rng = new RandomGenerator(seed);
    const walk = options.MapGeneration.Options as DrunkardsWalkWithSmoothingOptions;
    const { map, openSpaces } = MapUtils.generateFromDrunkardsWalkWithSmoothing(
        options.Dimensions.width, options.Dimensions.height,
        walk.percentOpen, walk.maxWalkers, walk.walkerLifetime, walk.smoothingSteps, rng,
    );
    const edges = MapUtils.createMergedEdgesFromTilemap(map);
    const skeleton = LevelUtils.createLevelSkeletonFromProcGenMap(map, openSpaces, options, rng);
    return { map, edges, skeleton };
}

/** Flood fill over open tiles (gates/switches/exits are all open tiles). */
export function reachableFrom(map: number[][], start: Point): Set<string> {
    const seen = new Set<string>([`${start.x},${start.y}`]);
    const stack = [start];
    while (stack.length) {
        const { x, y } = stack.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (map[ny]?.[nx] !== 0) continue;
            const key = `${nx},${ny}`;
            if (seen.has(key)) continue;
            seen.add(key);
            stack.push({ x: nx, y: ny });
        }
    }
    return seen;
}
