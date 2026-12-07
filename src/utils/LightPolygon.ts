// Pure light visibility polygon (no PIXI / Planck / DOM). The PIXI side of lighting lives in LightUtils.
import type { Segment } from './types';

const rayTables = new Map<number, Float64Array>();

/**
 * Cached [cos0, sin0, cos1, sin1, ...] for numRays evenly spaced angles starting at 0. The table is shared by
 * every light and LIDAR pulse with the same numRays, so it is typed read-only: copy it before changing values.
 */
export function getRayDirections(numRays: number): ArrayLike<number> {
    let table = rayTables.get(numRays);
    if (!table) {
        table = new Float64Array(numRays * 2);
        for (let i = 0; i < numRays; i++) {
            const angle = (i / numRays) * Math.PI * 2;
            table[i * 2] = Math.cos(angle);
            table[i * 2 + 1] = Math.sin(angle);
        }
        rayTables.set(numRays, table);
    }
    return table;
}

/**
 * Builds the visibility polygon ("light cone") around an origin as a radial vertex fan: one vertex per
 * fixed-angle ray, in ascending angle order, written to `out` as [x0, y0, x1, y1, ...] (world meters).
 * Allocation-free: only the first `segCount` entries of `segments` are tested (a reusable scratch array).
 * A hit exactly at `lightRadius` does not count (strict `t < closest`), unlike `SpatialGrid.raycast`.
 *
 * @returns the vertex count (= numRays). `out` must hold at least numRays * 2 floats.
 */
export function buildLightPolygon(
    ox: number,
    oy: number,
    segments: Segment[],
    segCount: number,
    numRays: number,
    lightRadius: number,
    out: Float32Array
): number {
    const dirs = getRayDirections(numRays);
    for (let i = 0; i < numRays; i++) {
        const dx = dirs[i * 2];
        const dy = dirs[i * 2 + 1];
        let closest = lightRadius;
        for (let s = 0; s < segCount; s++) {
            // Inlined ray/segment test, ~1.7x faster than calling CollisionUtils.raySegmentT. Deliberately NOT
            // bit-identical to it: multiplies by 1/cross and uses a strict `t < closest` (changing either moves
            // shadow edges). LightPolygon.test.ts only checks it against findClosestIntersection to 1e-4.
            const seg = segments[s];
            const ax = seg.a.x, ay = seg.a.y;
            const sx = seg.b.x - ax, sy = seg.b.y - ay;
            const cross = dx * sy - dy * sx;
            if (cross * cross < 1e-20 * (sx * sx + sy * sy)) continue; // parallel or degenerate
            const inv = 1 / cross;
            const t = ((ax - ox) * sy - (ay - oy) * sx) * inv;
            if (!(t > 0 && t < closest)) continue;
            const u = ((ax - ox) * dy - (ay - oy) * dx) * inv;
            if (u >= 0 && u <= 1) closest = t;
        }
        out[i * 2] = ox + dx * closest;
        out[i * 2 + 1] = oy + dy * closest;
    }
    return numRays;
}

/**
 * Triangle indices for a light's mask mesh: vertex 0 is the light's centre and vertices 1..numRays the polygon, so
 * triangle i is (centre, ray i, ray i + 1), wrapping at the end. A radial fan is star-shaped around its centre, so
 * this covers it exactly, with no ear clipping (PIXI's Graphics fill ran earcut on every light every frame, #93).
 */
export function lightFanIndices(numRays: number): Uint32Array {
    const out = new Uint32Array(numRays * 3);
    for (let i = 0; i < numRays; i++) {
        out[i * 3] = 0;
        out[i * 3 + 1] = i + 1;
        out[i * 3 + 2] = i + 1 < numRays ? i + 2 : 1;
    }
    return out;
}

/**
 * Writes a light's mask mesh positions (pixels, relative to the light at `ox`, `oy` meters): the centre at 0,0, then
 * each of the `count` polygon vertices. With no polygon (`count` 0) every vertex collapses onto the centre, so the
 * mesh covers nothing, as an empty mask did. `out` holds (numRays + 1) * 2 floats.
 */
export function writeLightFanPositions(
    polygon: ArrayLike<number>,
    count: number,
    ox: number,
    oy: number,
    ppm: number,
    out: Float32Array
): void {
    out[0] = 0;
    out[1] = 0;
    if (count === 0) {
        out.fill(0);
        return;
    }
    for (let i = 0; i < count; i++) {
        out[(i + 1) * 2] = (polygon[i * 2] - ox) * ppm;
        out[(i + 1) * 2 + 1] = (polygon[i * 2 + 1] - oy) * ppm;
    }
}
