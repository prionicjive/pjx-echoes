// Test-only LIDAR fixtures: the golden caves/origins and a quantized stretch summary.
import { buildLidarSurface, type LidarSurface } from '../lidar/LidarSurface';
import { createLightCollisionData, type LightCollisionData } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';
import { buildCave } from './caves';

export interface StretchLike { loop: number; from: number; length: number; triggerRadius: number }

export interface LidarCase { label: string; origin: Point; collision: LightCollisionData; surface: LidarSurface }

const GOLDEN_CAVES = [
    { seed: 'lidar-golden-1', depth: 1 },
    { seed: 'lidar-golden-3', depth: 3 },
    { seed: 'bench-depth-6', depth: 6 },
];

const surfaceCache = new Map<string, LidarSurface>();

/** The cave's LIDAR surface built the way `LevelBlueprint` + `Level` do (rounded contour edges + grid). */
function caveSurface(seed: string, depth: number): LidarSurface {
    const key = `${seed}@${depth}`;
    let surface = surfaceCache.get(key);
    if (!surface) {
        const { contours } = buildCave(seed, depth);
        surfaceCache.set(key, surface = buildLidarSurface(contours, createLightCollisionData(contours.edges)));
    }
    return surface;
}

const tileCentre = (p: Point): Point => ({ x: p.x + 0.5, y: p.y + 0.5 });

/** 3 caves (Depths 1, 3, 6) x 3 origins (player spawn, first Sentry, last Sentry), at tile centres. */
export function goldenLidarCases(): LidarCase[] {
    return GOLDEN_CAVES.flatMap(({ seed, depth }) => {
        const { skeleton } = buildCave(seed, depth);
        const surface = caveSurface(seed, depth);
        const s = skeleton.sentryPositions;
        const origins: [string, Point][] = [['spawn', skeleton.playerSpawnPosition], ['sentry0', s[0]], ['sentryN', s[s.length - 1]]];
        return origins.map(([name, p]) => ({ label: `${seed}@${depth} ${name}`, origin: tileCentre(p), collision: surface.collision, surface }));
    });
}

/** Every spawn and Sentry origin of the golden caves (the wider parity sweep). */
export function sweepLidarCases(): LidarCase[] {
    return GOLDEN_CAVES.flatMap(({ seed, depth }) => {
        const { skeleton } = buildCave(seed, depth);
        const surface = caveSurface(seed, depth);
        return [skeleton.playerSpawnPosition, ...skeleton.sentryPositions]
            .map((p, i) => ({ label: `${seed}@${depth} #${i}`, origin: tileCentre(p), collision: surface.collision, surface }));
    });
}

/** FNV-1a (32-bit) over the bytes of a Float64 sequence. */
function hashFloats(values: number[]): string {
    const bytes = new Uint8Array(new Float64Array(values).buffer);
    let h = 0x811c9dc5;
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
}

/** Rounds to 1e-9 so a 1-ulp libm difference between Node versions cannot change a hash. */
const q = (v: number) => Math.round(v * 1e9) / 1e9;

/** Counts, trigger range and quantized hashes of a stretch list (order-sensitive). */
export function summarizeStretches(stretches: readonly StretchLike[], hitRays: number) {
    const triggers = stretches.map(st => q(st.triggerRadius));
    return {
        stretches: stretches.length,
        hitRays,
        totalLength: q(stretches.reduce((sum, st) => sum + st.length, 0)),
        triggerMin: Math.min(...triggers),
        triggerMax: Math.max(...triggers),
        triggerHash: hashFloats(triggers),
        stretchHash: hashFloats(stretches.flatMap(st => [st.loop, q(st.from), q(st.length)])),
    };
}
