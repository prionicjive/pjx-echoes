// Test-only helpers: build caves through the real pure builders (level/LevelBlueprint), so tests and the game
// share one generation pipeline. Only the blocky reference `edges` are test-specific.
import { buildPracticeBlueprint, buildProcGenBlueprint } from '../level/LevelBlueprint';
import { isSolid, type TileMap } from '../utils/TileKind';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import type { Point } from '../utils/types';
import type { LevelSkeleton } from '../level/LevelSkeleton';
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

/** Practice room `index` (0-based): the same `buildPracticeBlueprint` call World makes. */
export function buildPracticeRoom(index: number) {
    return buildPracticeBlueprint(index);
}

/**
 * Flood fill over open tiles from `start`. Gate, switch and exit tiles are open in the tile map, so pass the
 * closed gates as `blocked` (`"x,y"` keys) to treat them as walls, the way their physics bodies do in the game.
 */
export function reachableFrom(map: TileMap, start: Point, blocked: ReadonlySet<string> = new Set()): Set<string> {
    const seen = new Set<string>([`${start.x},${start.y}`]);
    const stack = [start];
    while (stack.length) {
        const { x, y } = stack.pop()!;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            const tile = map[ny]?.[nx];
            if (tile === undefined || isSolid(tile)) continue;
            const key = `${nx},${ny}`;
            if (seen.has(key) || blocked.has(key)) continue;
            seen.add(key);
            stack.push({ x: nx, y: ny });
        }
    }
    return seen;
}

const keyOf = (p: Point) => `${p.x},${p.y}`;

/** Gate-aware solvability of a cave, as `solveGates` plays it. Indices follow `skeleton.exitGroups`. */
export interface GateSolve {
    /** Per group: is its switch reachable from the spawn with EVERY gate closed? (ungated groups: true) */
    switchReachableAllClosed: boolean[];
    /** Group indices in the order their switches were pressed (each round presses every switch it reaches). */
    openOrder: number[];
    /** Per group: is its exit reachable once every switch the player can reach has been pressed? */
    exitReachable: boolean[];
    /** Tiles reachable at the end, with every openable gate open. */
    finalReach: Set<string>;
}

/**
 * Plays a cave's gates the way the game does: gates are walls until their own group's switch is touched
 * (`Level` opens a group when its switch is pressed), and the player may press any switch they can reach.
 * Repeats "flood fill with the still-closed gates blocked, press every reachable switch" until nothing changes.
 */
export function solveGates(map: TileMap, skeleton: Pick<LevelSkeleton, 'playerSpawnPosition' | 'exitGroups'>): GateSolve {
    const groups = skeleton.exitGroups;
    const spawn = skeleton.playerSpawnPosition;
    const gatesOf = (open: ReadonlySet<number>) => {
        const blocked = new Set<string>();
        groups.forEach((g, i) => { if (!open.has(i)) for (const p of g.gatesPositions) blocked.add(keyOf(p)); });
        return blocked;
    };
    // A group with no switch has no gates to open (an ASCII room's ungated exit): it counts as open from the start.
    const switchReached = (reach: ReadonlySet<string>, i: number) => {
        const s = groups[i].switchPosition;
        return s ? reach.has(keyOf(s)) : true;
    };

    const allClosed = reachableFrom(map, spawn, gatesOf(new Set()));
    const switchReachableAllClosed = groups.map((_, i) => switchReached(allClosed, i));

    const open = new Set<number>();
    const openOrder: number[] = [];
    let reach = allClosed;
    for (;;) {
        const pressed = groups.map((_, i) => i).filter(i => !open.has(i) && switchReached(reach, i));
        if (pressed.length === 0) break;
        for (const i of pressed) { open.add(i); openOrder.push(i); }
        reach = reachableFrom(map, spawn, gatesOf(open));
    }
    return {
        switchReachableAllClosed,
        openOrder,
        exitReachable: groups.map(g => reach.has(keyOf(g.exitPosition))),
        finalReach: reach,
    };
}
