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

/** Pinned floats are rounded to this many meters (1 µm). */
const QUANTUM = 1e-6;

/**
 * `v` in whole QUANTUM units. V8 versions differ by a few ulps in `Math.hypot` etc. (up to ~1e-12 m after a long
 * walk on an 800 m loop), so a value within 1e-11 m of a rounding boundary could round either way on another Node:
 * refuse it instead of pinning a coin flip. If this throws after an intended change, pick another QUANTUM (or
 * origin) rather than shrinking the margin.
 */
function q(v: number): number {
    const units = v / QUANTUM;
    const frac = units - Math.floor(units);
    if (Math.abs(frac - 0.5) < 1e-5) throw new Error(`golden value ${v} is within 1e-11 m of a rounding boundary`);
    return Math.round(units);
}

/**
 * Counts, trigger range and a hash of a stretch list, rounded to 1 µm. Order-insensitive on purpose: stretches
 * with exactly equal triggers (symmetric walls around a tile-centre origin) are reordered by a 1-ulp difference
 * between Node versions, and the order within a tie never matters (they activate on the same frame). That the
 * list is sorted by trigger is tested in LidarScan.test.ts.
 */
export function summarizeStretches(stretches: readonly StretchLike[], hitRays: number) {
    const rows = stretches.map(st => [q(st.triggerRadius), st.loop, q(st.from), q(st.length)]);
    rows.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
    const um = (units: number) => (units * QUANTUM).toFixed(6);
    return {
        stretches: stretches.length,
        hitRays,
        totalLength: um(q(stretches.reduce((sum, st) => sum + st.length, 0))),
        triggerMin: um(rows.length ? rows[0][0] : 0),
        triggerMax: um(rows.length ? rows[rows.length - 1][0] : 0),
        stretchHash: hashFloats(rows.flat()),
    };
}
