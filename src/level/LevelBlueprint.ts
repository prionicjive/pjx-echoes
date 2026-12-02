// Pure "what is this cave?" (no PIXI / Planck / GSAP / DOM): seed + options or ASCII rows -> tile map, open tiles,
// entity positions (LevelSkeleton) and rounded wall contours. LevelFactory turns a blueprint into a live Level;
// tests (src/testing/caves.ts) call the same builders, so there is one generation pipeline.
//
// Determinism: every random choice flows through one seeded RandomGenerator, in this order: map generation,
// then (contours, no RNG) placement: player spawn, exits + gate rings, switches + exit colours, torches, antis,
// Sentries. Golden-pinned in src/testing/blueprintGolden.test.ts; any reordering changes every cave.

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

/** Build stages reported to `onPhase` as each finishes (`?perf` buckets; placement reports as `'map'`). */
export type BlueprintPhase = 'map' | 'contours';
type PhaseHook = (phase: BlueprintPhase) => void;

const buildContours = (map: TileMap) => buildCaveContours(map, { tileSize: 1, ...Config.Contour });

/**
 * Procedural cave from already-resolved options (see DepthScaling.resolveProcGenForDepth). `seed` overrides
 * `options.seed`; with neither, RandomGenerator picks a random seed (reported back in `seed`).
 */
export function buildProcGenBlueprint(options: ProcGenLevelOptions, seed?: string, onPhase?: PhaseHook): LevelBlueprint {
    const rng = new RandomGenerator(seed ?? options.seed);
    // Logged before generating so the seed of a cave that throws (e.g. no spawn tile) can still be reproduced
    if (Config.Debug.showDebugText) console.log("Generating level with seed: " + rng.seed);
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

    // Placement splices the tiles it uses, so it works on a copy and the blueprint keeps the full list
    const skeleton = createSkeleton(map, [...openSpaces], options, rng);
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

function createSkeleton(map: TileMap, openSpaces: string[], levelOptions: ProcGenLevelOptions, rng: RandomGenerator): LevelSkeleton {
    const dimensions = {
        width: map[0].length,
        height: map.length
    };

    const playerSpawnPosition = spliceRandomValidPoint(openSpaces, rng);

    if (!playerSpawnPosition) {
        throw new Error("Failed to create player spawn position - Pack up your bags and go home, there's nothing to be done here!");
    }

    // Placement order matters: exits (+ gates) consume openSpaces first, then switches,
    // then collectibles. Each step constrains the next.
    const exitGroups = createExitGroups(openSpaces, playerSpawnPosition, levelOptions, rng);
    const torchPositions = createEntityPositions(openSpaces, levelOptions.torchChance, rng, levelOptions.torchCount);
    const antiPositions = createEntityPositions(openSpaces, levelOptions.antiChance, rng, levelOptions.antiCount);
    const sentryPositions = createEntityPositions(openSpaces, levelOptions.sentryChance, rng, levelOptions.sentryCount);

    return {
        dimensions,
        playerSpawnPosition,
        exitGroups,
        torchPositions,
        antiPositions,
        sentryPositions
    };
}

/**
 * Places `exactCount` entities when given, otherwise `Math.ceil(openSpaces.length * chance)`,
 * splicing each chosen tile. Stops early if the cave runs out of open tiles.
 */
function createEntityPositions(openSpaces: string[], chance: number, rng: RandomGenerator, exactCount?: number): Point[] {
    const positions: Point[] = [];
    const count = exactCount ?? Math.ceil(openSpaces.length * chance);
    for (let i = 0; i < count; i++) {
        const pos = spliceRandomValidPoint(openSpaces, rng);
        if (!pos) break;
        positions.push(pos);
    }
    return positions;
}

/**
 * Places all exits, their surrounding gate rings, and a paired switch for each exit.
 * Mutates openSpaces in place — consumed tiles are no longer available for later placements.
 */
function createExitGroups(
    openSpaces: string[],
    playerSpawnPoint: Point,
    levelOptions: ProcGenLevelOptions,
    rng: RandomGenerator
): ExitGroup[] {
    const exitGroups: ExitGroup[] = [];
    const exitPositions: Point[] = [];
    const allGatedAreas: Point[] = [];
    const palette = distinctColors();

    // Remove a tile from the available pool so nothing else spawns on it.
    const removePoint = (point: Point) => {
        const index = openSpaces.indexOf(`${point.x},${point.y}`);
        if (index !== -1) openSpaces.splice(index, 1);
    };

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
        removePoint(exitPos);

        for (let y = -radius; y <= radius; y++) {
            for (let x = -radius; x <= radius; x++) {
                if (x === 0 && y === 0) continue;
                const pos = { x: exitPos.x + x, y: exitPos.y + y };
                if (Math.abs(x) === radius || Math.abs(y) === radius) {
                    if (openSpaces.includes(`${pos.x},${pos.y}`)) {
                        removePoint(pos);
                        positions.push(pos);
                    }
                } else {
                    removePoint(pos);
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
        if (openSpaces.length === 0) break;

        let exitPos: Point | null = null;

        for (let attempt = 0; attempt < levelOptions.exitPlacementRetries; attempt++) {
            const candidate = getRandomValidPointWithMinDistance(
                openSpaces,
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
            exitPos = spliceRandomValidPoint(openSpaces, rng);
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
                openSpaces,
                exitPos,
                levelOptions.minDistanceBetweenSwitchAndExit,
                rng
            );
            if (!candidate) break;

            if (!isInGatedArea(candidate)) {
                switchPos = candidate;
                removePoint(switchPos);
                break;
            }
        }

        if (!switchPos) {
            console.warn(`[LevelGen] Switch for exit ${i}: placement fell back to unconstrained (gated-area constraint unmet)`);

            // Try any space outside gated areas before giving up on constraints entirely
            const validSpaces = openSpaces.filter(space => {
                const [x, y] = space.split(',').map(Number);
                return !isInGatedArea({ x, y });
            });

            if (validSpaces.length > 0) {
                const [x, y] = validSpaces[rng.nextInt(validSpaces.length)].split(',').map(Number);
                switchPos = { x, y };
                removePoint(switchPos);
            } else {
                switchPos = spliceRandomValidPoint(openSpaces, rng);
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

function spliceRandomValidPoint(validSpaces: string[], rng: RandomGenerator): Point | null {
    const randomIndex = rng.nextInt(validSpaces.length);
    const validSpace = validSpaces.splice(randomIndex, 1)[0];
    if (!validSpace) return null;
    const [validX, validY]: string[] = validSpace.split(",");
    return { x: Number(validX), y: Number(validY) };
}

function getRandomValidPointWithMinDistance(
    validSpaces: string[],
    startPoint: Point,
    minDistance: number,
    rng: RandomGenerator
): Point | null {
    const farSpaces = validSpaces.filter((space) => {
        const [x, y] = space.split(',').map(Number);
        return Math.sqrt((x - startPoint.x) ** 2 + (y - startPoint.y) ** 2) >= minDistance;
    });

    const pool = farSpaces.length > 0 ? farSpaces : validSpaces;
    const validSpace = pool[rng.nextInt(pool.length)];
    if (!validSpace) return null;

    const [x, y] = validSpace.split(',').map(Number);
    return { x, y };
}
