// Pure "what is this cave?" (no PIXI / Planck / GSAP / DOM): seed + options or ASCII rows -> tile map, open tiles,
// entity positions (LevelSkeleton) and rounded wall contours. LevelFactory turns a blueprint into a live Level;
// tests (src/testing/caves.ts) call the same builders, so there is one generation pipeline.
//
// Determinism: every random choice flows through one seeded RandomGenerator, in this order: map generation,
// then (contours, no RNG) placement: player spawn, exits + gate rings, switches + exit colours (re-rolled only when
// the gates would make the cave unsolvable, GateSolve), torches, Sentries, Stalkers. Golden-pinned in src/testing/blueprintGolden.test.ts; any reordering changes every cave.

import { Config } from '../config/Config';
import type { ProcGenLevelOptions } from '../config/ProcGenLevelsConfig';
import { buildCaveContours, type ContourGeometry } from '../utils/CaveContourUtils';
import { distinctColors, randomColor } from '../utils/ColorMath';
import { MapUtils } from '../utils/MapUtils';
import { RandomGenerator } from '../utils/RandomGenerator';
import type { Point } from '../utils/types';
import { parseAsciiRoom } from './AsciiRoom';
import type { ExitGroup } from './ExitGroup';
import type { LevelSkeleton } from './LevelSkeleton';
import { isStrictlySolvable } from './GateSolve';
import { isSolid, type TileMap } from '../utils/TileKind';

export interface LevelBlueprint {
    /** The seed the cave was generated from (`practice-N` for Practice rooms). */
    readonly seed: string;
    readonly map: TileMap;
    /**
     * Non-solid tiles as `"x,y"`, BEFORE placement. Procgen: every open tile, all reachable (map gen walls off
     * the rest), in flood-fill order. ASCII: every non-solid tile in row-major order, NOT checked for reachability.
     */
    readonly openSpaces: readonly string[];
    readonly skeleton: LevelSkeleton;
    readonly contours: ContourGeometry;
}

/**
 * Wander Mode (#139): the same cave with no Stalkers. Placement already ran, so every other draw (and the seed) is
 * unchanged: the cave is the one its seed names, minus its hunters.
 */
export function withoutStalkers(blueprint: LevelBlueprint): LevelBlueprint {
    return { ...blueprint, skeleton: { ...blueprint.skeleton, stalkerPositions: [] } };
}

/** Build stages reported to `onPhase` as each finishes (`?debug` buckets; placement reports as `'map'`). */
export type BlueprintPhase = 'map' | 'contours';
type PhaseHook = (phase: BlueprintPhase) => void;

const buildContours = (map: TileMap) => buildCaveContours(map, { tileSize: 1, ...Config.Contour });

/**
 * Procedural cave from already-resolved options (see DepthScaling.resolveProcGenForDepth). `seed` overrides
 * `options.seed`; with neither, RandomGenerator picks a random seed (reported back in `seed`).
 */
export function buildProcGenBlueprint(options: ProcGenLevelOptions, seed?: string, onPhase?: PhaseHook): LevelBlueprint {
    const rng = new RandomGenerator(seed ?? options.seed);
    const walk = options.MapGeneration.Options;
    const { map, openSpaces } = MapUtils.generateFromDrunkardsWalkWithSmoothing(
        options.Dimensions.width,
        options.Dimensions.height,
        walk.percentOpen,
        walk.maxWalkers,
        walk.walkerLifetime,
        walk.smoothingSteps,
        rng
    );
    onPhase?.('map');

    const contours = buildContours(map);
    onPhase?.('contours');

    // Placement consumes tiles from its own parsed pool, so the blueprint keeps the full pre-placement list
    const skeleton = createSkeleton(map, openSpaces, options, rng);
    onPhase?.('map'); // placement counts with map generation

    return { seed: rng.seed, map, openSpaces, skeleton, contours };
}

/**
 * Hand-crafted room from ASCII rows (see PracticeConfig for the legend). Goes through the same contour builder
 * as procgen, so physics, lighting, LIDAR and the rest behave identically. `exitColor` tints the exit group.
 */
export function buildAsciiBlueprint(rows: readonly string[], exitColor: number, seed: string, onPhase?: PhaseHook): LevelBlueprint {
    const { map, skeleton } = parseAsciiRoom(rows, exitColor);
    const openSpaces: string[] = [];
    map.forEach((row, y) => row.forEach((tile, x) => { if (!isSolid(tile)) openSpaces.push(`${x},${y}`); }));
    onPhase?.('map');

    const contours = buildContours(map);
    onPhase?.('contours');

    return { seed, map, openSpaces, skeleton, contours };
}

/**
 * Practice room `index` (0-based, `Config.Practice.rooms`) exactly as the game builds it: gate/switch colour
 * `distinctColors()[Config.Practice.gateColorIndex]`, seed label `practice-N` (1-based).
 */
export function buildPracticeBlueprint(index: number, onPhase?: PhaseHook): LevelBlueprint {
    const room = Config.Practice.rooms[index];
    if (!room) throw new Error(`No practice room ${index}`);
    return buildAsciiBlueprint(room.rows, distinctColors()[Config.Practice.gateColorIndex], `practice-${index + 1}`, onPhase);
}

// ---------------------------------------------------------------------------
// Placement (procgen). Every helper below consumes `rng`; keep the call order.
// ---------------------------------------------------------------------------

/**
 * The open tiles placement draws from, parsed once. `tiles` keeps the `openSpaces` order exactly, because every
 * random pick is an index into it (`rng.nextInt(length)`); `keys` mirrors it for O(1) membership.
 * Tiles are never mutated, so picks may be handed out as-is.
 */
class OpenTilePool {
    readonly tiles: Point[];
    private readonly keys: Set<string>;

    constructor(openSpaces: readonly string[]) {
        this.tiles = openSpaces.map(space => {
            const [x, y] = space.split(',').map(Number);
            return { x, y };
        });
        this.keys = new Set(openSpaces);
    }

    /** An independent copy with the same tiles in the same order (so the same draws pick the same tiles). */
    clone(): OpenTilePool {
        return new OpenTilePool(this.tiles.map(t => `${t.x},${t.y}`));
    }

    get size(): number { return this.tiles.length; }

    has(point: Point): boolean { return this.keys.has(`${point.x},${point.y}`); }

    /** Removes the tile at `point` if it is still open; no-op otherwise. */
    remove(point: Point): void {
        if (!this.keys.delete(`${point.x},${point.y}`)) return;
        this.tiles.splice(this.tiles.findIndex(t => t.x === point.x && t.y === point.y), 1);
    }

    /** Removes and returns the tile at `index`, or undefined past the end. */
    takeAt(index: number): Point | undefined {
        const tile = this.tiles.splice(index, 1)[0];
        if (tile) this.keys.delete(`${tile.x},${tile.y}`);
        return tile;
    }
}

/** Re-rolls of exit + switch placement before a cave that fails the gate check is kept as it is (warned). */
const SOLVABLE_PLACEMENT_RETRIES = 10;

function createSkeleton(map: TileMap, openSpaces: readonly string[], levelOptions: ProcGenLevelOptions, rng: RandomGenerator): LevelSkeleton {
    const dimensions = {
        width: map[0].length,
        height: map.length
    };
    let pool = new OpenTilePool(openSpaces);

    const playerSpawnPosition = spliceRandomValidPoint(pool, rng);

    if (!playerSpawnPosition) {
        throw new Error("Failed to create player spawn position - Pack up your bags and go home, there's nothing to be done here!");
    }

    // Placement order matters: exits (+ gates) consume the pool first, then switches,
    // then collectibles. Each step constrains the next.
    // A gate ring can seal a tunnel or cage the spawn (#135), so a cave that fails the strict gate check re-rolls
    // its exits and switches from the same pool. A solvable cave draws nothing extra (its RNG stream and every
    // later position are unchanged); only a re-rolled cave's later draws shift.
    const beforeExits = pool.clone();
    let exitGroups = createExitGroups(pool, playerSpawnPosition, levelOptions, rng);
    for (let retry = 1; retry <= SOLVABLE_PLACEMENT_RETRIES && !isStrictlySolvable(map, { playerSpawnPosition, exitGroups }); retry++) {
        console.warn(`[LevelGen] Gates leave the cave unsolvable: re-roll ${retry} of the exit groups`);
        pool = beforeExits.clone();
        exitGroups = createExitGroups(pool, playerSpawnPosition, levelOptions, rng);
    }
    const torchPositions = createEntityPositions(pool, levelOptions.torchChance, rng, levelOptions.torchCount);
    const sentryPositions = createEntityPositions(pool, levelOptions.sentryChance, rng, levelOptions.sentryCount);
    // Last draw (appended, so every earlier position is unchanged): far from the spawn
    const stalkerPositions = createFarPositions(
        pool, playerSpawnPosition, levelOptions.minDistanceBetweenPlayerSpawnAndStalker, rng, levelOptions.stalkerCount ?? 0,
    );

    return {
        dimensions,
        playerSpawnPosition,
        exitGroups,
        torchPositions,
        sentryPositions,
        stalkerPositions,
    };
}

/**
 * Places up to `count` entities at least `minDistance` (straight line) from `from`, one draw each, taking each
 * chosen tile. A draw that finds no tile that far is skipped rather than placed next to the player.
 */
function createFarPositions(pool: OpenTilePool, from: Point, minDistance: number, rng: RandomGenerator, count: number): Point[] {
    const positions: Point[] = [];
    for (let i = 0; i < count; i++) {
        const pos = getRandomValidPointWithMinDistance(pool, from, minDistance, rng);
        if (!pos || Math.hypot(pos.x - from.x, pos.y - from.y) < minDistance) continue;
        pool.remove(pos);
        positions.push(pos);
    }
    return positions;
}

/**
 * Places `exactCount` entities when given, otherwise `Math.ceil(pool.size * chance)`,
 * taking each chosen tile. Stops early if the cave runs out of open tiles.
 */
function createEntityPositions(pool: OpenTilePool, chance: number, rng: RandomGenerator, exactCount?: number): Point[] {
    const positions: Point[] = [];
    const count = exactCount ?? Math.ceil(pool.size * chance);
    for (let i = 0; i < count; i++) {
        const pos = spliceRandomValidPoint(pool, rng);
        if (!pos) break;
        positions.push(pos);
    }
    return positions;
}

/**
 * Places all exits, their surrounding gate rings, and a paired switch for each exit.
 * Consumes tiles from `pool`; they are no longer available for later placements.
 */
function createExitGroups(
    pool: OpenTilePool,
    playerSpawnPoint: Point,
    levelOptions: ProcGenLevelOptions,
    rng: RandomGenerator
): ExitGroup[] {
    const exitGroups: ExitGroup[] = [];
    const exitPositions: Point[] = [];
    const allGatedAreas: Point[] = [];
    const palette = distinctColors();

    const isTooClose = (point: Point, points: Point[], minDistance: number): boolean =>
        points.some(p => Math.hypot(p.x - point.x, p.y - point.y) < minDistance);

    const isInGatedArea = (point: Point): boolean =>
        allGatedAreas.some(gatePos =>
            Math.abs(gatePos.x - point.x) <= levelOptions.radiusAroundExitForGates &&
            Math.abs(gatePos.y - point.y) <= levelOptions.radiusAroundExitForGates
        );

    // Carves out the exit tile and places gate tiles on the perimeter of a square radius.
    // Returns the gate positions that were successfully placed.
    const setupGatedAreaAroundExit = (exitPos: Point, radius: number): Point[] => {
        const positions: Point[] = [];
        pool.remove(exitPos);

        for (let y = -radius; y <= radius; y++) {
            for (let x = -radius; x <= radius; x++) {
                if (x === 0 && y === 0) continue;
                const pos = { x: exitPos.x + x, y: exitPos.y + y };
                if (Math.abs(x) === radius || Math.abs(y) === radius) {
                    if (pool.has(pos)) {
                        pool.remove(pos);
                        positions.push(pos);
                    }
                } else {
                    pool.remove(pos);
                }
            }
        }

        return positions;
    };

    // -----------------------------------------------------------------------
    // Pass 1: Place exits and their gate rings
    // -----------------------------------------------------------------------
    const exitData: Array<{ exitPos: Point; gatePositions: Point[] }> = [];

    for (let i = 0; i < levelOptions.numExits; i++) {
        if (pool.size === 0) break;

        let exitPos: Point | null = null;

        for (let attempt = 0; attempt < levelOptions.exitPlacementRetries; attempt++) {
            const candidate = getRandomValidPointWithMinDistance(
                pool,
                playerSpawnPoint,
                levelOptions.minDistanceBetweenPlayerSpawnAndExit,
                rng
            );
            if (!candidate) break;

            if (!isTooClose(candidate, exitPositions, levelOptions.minDistanceBetweenExits)) {
                exitPos = candidate;
                break;
            }
        }

        if (!exitPos) {
            console.warn(`[LevelGen] Exit ${i}: placement fell back to unconstrained (distance constraints unmet)`);
            exitPos = spliceRandomValidPoint(pool, rng);
        }

        if (!exitPos) break;

        const gatePositions = setupGatedAreaAroundExit(exitPos, levelOptions.radiusAroundExitForGates);
        exitData.push({ exitPos, gatePositions });
        allGatedAreas.push(...gatePositions);
        exitPositions.push(exitPos);
    }

    // -----------------------------------------------------------------------
    // Pass 2: Place a switch for each exit
    // -----------------------------------------------------------------------
    for (let i = 0; i < exitData.length; i++) {
        const { exitPos, gatePositions } = exitData[i];
        let switchPos: Point | null = null;

        for (let attempt = 0; attempt < levelOptions.switchPlacementRetries; attempt++) {
            const candidate = getRandomValidPointWithMinDistance(
                pool,
                exitPos,
                levelOptions.minDistanceBetweenSwitchAndExit,
                rng
            );
            if (!candidate) break;

            if (!isInGatedArea(candidate)) {
                switchPos = candidate;
                pool.remove(switchPos);
                break;
            }
        }

        if (!switchPos) {
            console.warn(`[LevelGen] Switch for exit ${i}: placement fell back to unconstrained (gated-area constraint unmet)`);

            // Try any space outside gated areas before giving up on constraints entirely
            const validSpaces = pool.tiles.filter(tile => !isInGatedArea(tile));

            if (validSpaces.length > 0) {
                switchPos = validSpaces[rng.nextInt(validSpaces.length)];
                pool.remove(switchPos);
            } else {
                switchPos = spliceRandomValidPoint(pool, rng);
            }
        }

        if (!switchPos) continue;

        const result = palette.splice(rng.nextInt(palette.length), 1);
        const color = result.length > 0 ? result[0] : randomColor();

        exitGroups.push({
            id: i,
            exitPosition: exitPos,
            gatesPositions: gatePositions,
            switchPosition: switchPos,
            color
        });
    }

    return exitGroups;
}

/** Takes a uniformly random tile out of the pool. Always draws once from `rng`, even when the pool is empty. */
function spliceRandomValidPoint(pool: OpenTilePool, rng: RandomGenerator): Point | null {
    return pool.takeAt(rng.nextInt(pool.size)) ?? null;
}

/**
 * A uniformly random tile at least `minDistance` from `startPoint` (any tile if none is that far), left in the
 * pool. Draws exactly once from `rng`, like the original filter-then-index version, and picks the same tile:
 * the k-th far tile in pool order. Counts then walks instead of allocating the filtered list each attempt.
 */
function getRandomValidPointWithMinDistance(
    pool: OpenTilePool,
    startPoint: Point,
    minDistance: number,
    rng: RandomGenerator
): Point | null {
    const tiles = pool.tiles;
    // Math.sqrt kept (not a squared compare) so boundary tiles classify exactly as before
    const isFar = (t: Point) => Math.sqrt((t.x - startPoint.x) ** 2 + (t.y - startPoint.y) ** 2) >= minDistance;

    let farCount = 0;
    for (const t of tiles) if (isFar(t)) farCount++;

    if (farCount === 0) return tiles[rng.nextInt(tiles.length)] ?? null;

    let k = rng.nextInt(farCount);
    for (const t of tiles) {
        if (isFar(t) && k-- === 0) return t;
    }
    return null; // unreachable: k < farCount
}
