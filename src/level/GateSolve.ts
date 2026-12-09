// Pure gate-aware reachability (no PIXI / Planck / DOM): gates are walls until their own group's switch is
// pressed, as in the game (Level.onSwitchPressed opens a group). LevelBlueprint re-rolls exit placement when a
// cave fails `isStrictlySolvable`; the solvability tests (level/CaveSolvability.test.ts) use the same solver.
import { isSolid, type TileMap } from '../utils/TileKind';
import type { Point } from '../utils/types';
import type { LevelSkeleton } from './LevelSkeleton';

const keyOf = (p: Point) => `${p.x},${p.y}`;

/**
 * Flood fill (4-connected) over non-solid tiles from `start`, as `"x,y"` keys. Gate, switch and exit tiles are
 * open in the tile map, so pass the closed gates as `blocked` to treat them as walls.
 */
export function reachableFrom(map: TileMap, start: Point, blocked: ReadonlySet<string> = new Set()): Set<string> {
    const seen = new Set<string>([keyOf(start)]);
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

/** Gate-aware solvability of a cave. Indices follow `skeleton.exitGroups`. */
export interface GateSolve {
    /** Per group: is its switch reachable from the spawn with EVERY gate closed? (a group without a switch: true) */
    switchReachableAllClosed: boolean[];
    /** Group indices in the order their switches were pressed (each round presses every switch it reaches). */
    openOrder: number[];
    /** Per group: is its exit reachable once every switch the player can reach has been pressed? */
    exitReachable: boolean[];
    /** Tiles reachable at the end, with every openable gate open. */
    finalReach: Set<string>;
}

type SolveInput = Pick<LevelSkeleton, 'playerSpawnPosition' | 'exitGroups'>;

/**
 * Plays a cave's gates: the player may press any switch they can reach, which opens that group's gates.
 * Repeats "flood fill with the still-closed gates blocked, press every reachable switch" until nothing changes.
 */
export function solveGates(map: TileMap, skeleton: SolveInput): GateSolve {
    const groups = skeleton.exitGroups;
    const spawn = skeleton.playerSpawnPosition;
    const closedGates = (open: ReadonlySet<number>) => {
        const blocked = new Set<string>();
        groups.forEach((g, i) => { if (!open.has(i)) for (const p of g.gatesPositions) blocked.add(keyOf(p)); });
        return blocked;
    };
    // A group with no switch has no gates to open (an ASCII room's ungated exit): it counts as open from the start.
    const switchReached = (reach: ReadonlySet<string>, i: number) => {
        const s = groups[i].switchPosition;
        return s ? reach.has(keyOf(s)) : true;
    };

    const allClosed = reachableFrom(map, spawn, closedGates(new Set()));
    const switchReachableAllClosed = groups.map((_, i) => switchReached(allClosed, i));

    const open = new Set<number>();
    const openOrder: number[] = [];
    let reach = allClosed;
    for (;;) {
        const pressed = groups.map((_, i) => i).filter(i => !open.has(i) && switchReached(reach, i));
        if (pressed.length === 0) break;
        for (const i of pressed) { open.add(i); openOrder.push(i); }
        reach = reachableFrom(map, spawn, closedGates(open));
    }
    return {
        switchReachableAllClosed,
        openOrder,
        exitReachable: groups.map(g => reach.has(keyOf(g.exitPosition))),
        finalReach: reach,
    };
}

/**
 * The strict rule (#135): with every gate closed the spawn reaches every switch, and once those are pressed
 * every exit is reachable. Same answer as `solveGates` (every `switchReachableAllClosed` and `exitReachable`
 * true; pinned in GateSolve.test.ts), on typed arrays: it runs on every procgen build. Pressing every switch
 * opens every gate, so the second fill has no gates at all.
 */
export function isStrictlySolvable(map: TileMap, skeleton: SolveInput): boolean {
    const height = map.length, width = map[0]?.length ?? 0;
    const gates = new Uint8Array(width * height);
    for (const g of skeleton.exitGroups) for (const p of g.gatesPositions) gates[p.y * width + p.x] = 1;
    const reached = (seen: Uint8Array, p: Point) => seen[p.y * width + p.x] === 1;

    const allClosed = fill(map, width, height, skeleton.playerSpawnPosition, gates);
    if (!skeleton.exitGroups.every(g => !g.switchPosition || reached(allClosed, g.switchPosition))) return false;
    const allOpen = fill(map, width, height, skeleton.playerSpawnPosition, null);
    return skeleton.exitGroups.every(g => reached(allOpen, g.exitPosition));
}

/** 4-connected flood fill over non-solid, non-`blocked` tiles; 1 marks a reached tile (index y * width + x). */
function fill(map: TileMap, width: number, height: number, start: Point, blocked: Uint8Array | null): Uint8Array {
    const seen = new Uint8Array(width * height);
    const stack = new Int32Array(width * height);
    let top = 0;
    seen[start.y * width + start.x] = 1;
    stack[top++] = start.y * width + start.x;
    while (top > 0) {
        const i = stack[--top];
        const x = i % width, y = (i - x) / width;
        for (let k = 0; k < 4; k++) {
            const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
            const ny = k === 2 ? y + 1 : k === 3 ? y - 1 : y;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const j = ny * width + nx;
            if (seen[j] || blocked?.[j] || isSolid(map[ny][nx])) continue;
            seen[j] = 1;
            stack[top++] = j;
        }
    }
    return seen;
}
