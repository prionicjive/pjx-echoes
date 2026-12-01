// Test-only LIDAR fixtures: the golden caves/origins and a bit-exact glow summary.
import { Config } from '../config/Config';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { createLightCollisionData, type LightCollisionData } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';
import { buildCave } from './caves';

export interface GlowLike {
    points: readonly { position: Point; color: number }[];
    triggerRadius: number;
    normal: { x: number; y: number };
}

export interface LidarCase { label: string; origin: Point; collision: LightCollisionData }

const GOLDEN_CAVES = [
    { seed: 'lidar-golden-1', depth: 1 },
    { seed: 'lidar-golden-3', depth: 3 },
    { seed: 'bench-depth-6', depth: 6 },
];

const collisionCache = new Map<string, LightCollisionData>();

/** The cave's collision data built the way `LevelUtils` + `Level` do (rounded contour edges + grid). */
function caveCollision(seed: string, depth: number): LightCollisionData {
    const key = `${seed}@${depth}`;
    let data = collisionCache.get(key);
    if (!data) {
        const { map } = buildCave(seed, depth);
        collisionCache.set(key, data = createLightCollisionData(buildCaveContours(map, { tileSize: 1, ...Config.Contour }).edges));
    }
    return data;
}

const tileCentre = (p: Point): Point => ({ x: p.x + 0.5, y: p.y + 0.5 });

/** 3 caves (Depths 1, 3, 6) x 3 origins (player spawn, first Sentry, last Sentry), at tile centres. */
export function goldenLidarCases(): LidarCase[] {
    return GOLDEN_CAVES.flatMap(({ seed, depth }) => {
        const { skeleton } = buildCave(seed, depth);
        const collision = caveCollision(seed, depth);
        const s = skeleton.sentryPositions;
        const origins: [string, Point][] = [['spawn', skeleton.playerSpawnPosition], ['sentry0', s[0]], ['sentryN', s[s.length - 1]]];
        return origins.map(([name, p]) => ({ label: `${seed}@${depth} ${name}`, origin: tileCentre(p), collision }));
    });
}

/** Every spawn and Sentry origin of the golden caves (the wider parity sweep). */
export function sweepLidarCases(): LidarCase[] {
    return GOLDEN_CAVES.flatMap(({ seed, depth }) => {
        const { skeleton } = buildCave(seed, depth);
        const collision = caveCollision(seed, depth);
        return [skeleton.playerSpawnPosition, ...skeleton.sentryPositions]
            .map((p, i) => ({ label: `${seed}@${depth} #${i}`, origin: tileCentre(p), collision }));
    });
}

/** FNV-1a (32-bit) over the bytes of a Float64 sequence. */
function hashFloats(values: number[]): string {
    const bytes = new Uint8Array(new Float64Array(values).buffer);
    let h = 0x811c9dc5;
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
}

/** Counts, trigger range and raw-bit hashes of a glow list (order-sensitive). */
export function summarizeGlows(glows: readonly GlowLike[], hitRays: number) {
    const triggers = glows.map(g => g.triggerRadius);
    return {
        glows: glows.length,
        hitRays,
        triggerMin: Math.min(...triggers),
        triggerMax: Math.max(...triggers),
        triggerHash: hashFloats(triggers),
        endpointHash: hashFloats(glows.flatMap(g => g.points.flatMap(p => [p.position.x, p.position.y]))),
        colorNormalHash: hashFloats(glows.flatMap(g => [...g.points.map(p => p.color), g.normal.x, g.normal.y])),
    };
}
