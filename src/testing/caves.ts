// Test-only helpers: build caves through the real pure builders (level/LevelBlueprint), so tests and the game
// share one generation pipeline. Only the blocky reference `edges` are test-specific.
import { buildTutorialBlueprint, buildProcGenBlueprint } from '../level/LevelBlueprint';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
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

/** Tutorial room `index` (0-based): the same `buildTutorialBlueprint` call World makes. */
export function buildTutorialRoom(index: number) {
    return buildTutorialBlueprint(index);
}
