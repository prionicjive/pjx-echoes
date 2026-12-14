// Pure light visibility polygon (no PIXI / Planck / DOM). The PIXI side of lighting lives in LightUtils.
import type { Point, Segment } from './types';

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
 * Most extra rays a light casts at wall corners (`buildExactLightPolygon`): two per silhouette corner within its
 * radius. The busiest lights in the bench caves need 26 (13 corners); past the cap the remaining corners fall back to
 * the fixed rays. Every mask fan carries this many spare slots, uploaded each rebuild, so keep it modest.
 */
export const MAX_CORNER_RAYS = 96;

/** Vertex slots a light's polygon and mask fan hold: the fixed rays plus the corner rays. */
export function lightPolygonCapacity(numRays: number): number {
    return numRays + MAX_CORNER_RAYS;
}

/** Radians either side of a corner: one ray grazes past it, the other stops on it, so the shadow edge is exact. */
const CORNER_EPSILON = 1e-4;
const TWO_PI = Math.PI * 2;

/** Distance along one ray to the nearest wall, or `maxT` (the same test, and strict `<`, as `buildLightPolygon`). */
function castRay(
    ox: number, oy: number, dx: number, dy: number, segments: Segment[], segCount: number, maxT: number,
): number {
    let closest = maxT;
    for (let s = 0; s < segCount; s++) {
        const seg = segments[s];
        const ax = seg.a.x, ay = seg.a.y;
        const sx = seg.b.x - ax, sy = seg.b.y - ay;
        const cross = dx * sy - dy * sx;
        if (cross * cross < 1e-20 * (sx * sx + sy * sy)) continue;
        const inv = 1 / cross;
        const t = ((ax - ox) * sy - (ay - oy) * sx) * inv;
        if (!(t > 0 && t < closest)) continue;
        const u = ((ax - ox) * dy - (ay - oy) * dx) * inv;
        if (u >= 0 && u <= 1) closest = t;
    }
    return closest;
}

/** True when `prev` and `nextPoint` (the walls either side of corner `p`) lie on the same side of the ray to `p`. */
function isSilhouette(ox: number, oy: number, prev: Point, p: Point, nextPoint: Point): boolean {
    const rx = p.x - ox, ry = p.y - oy;
    const a = rx * (prev.y - p.y) - ry * (prev.x - p.x);
    const b = rx * (nextPoint.y - p.y) - ry * (nextPoint.x - p.x);
    return a * b >= 0;
}

/** Adds the two rays either side of corner `p` (inside the radius only). Returns the new corner-ray count. */
function addCorner(ox: number, oy: number, p: Point, r2: number, scratch: Float64Array, corners: number): number {
    const dx = p.x - ox, dy = p.y - oy;
    const d2 = dx * dx + dy * dy;
    if (!(d2 < r2) || d2 < 1e-12) return corners;
    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle += TWO_PI;
    let before = angle - CORNER_EPSILON;
    if (before < 0) before += TWO_PI;
    let after = angle + CORNER_EPSILON;
    if (after >= TWO_PI) after -= TWO_PI;
    scratch[corners] = before;
    scratch[corners + 1] = after;
    return corners + 2;
}

/**
 * The visibility polygon with exact shadow edges: the fixed rays of `buildLightPolygon`, plus two rays just either side
 * of every wall corner within the radius, merged in ascending angle. With fixed rays alone a shadow edge falls between
 * two rays, so it is drawn up to one ray spacing off and steps from ray to ray as the light moves (the "choppy"
 * shadows in the v0.7.0 playtest); a corner ray pins it to the corner. `out` holds `lightPolygonCapacity(numRays) * 2`
 * floats, `scratch` at least `MAX_CORNER_RAYS`. Allocation-free. Returns the vertex count (numRays to the capacity).
 */
export function buildExactLightPolygon(
    ox: number,
    oy: number,
    segments: Segment[],
    segCount: number,
    numRays: number,
    lightRadius: number,
    out: Float32Array,
    scratch: Float64Array,
    next: ReadonlyMap<Segment, Segment> | undefined,
): number {
    // Corner angles. A contour corner only bounds a shadow where both of its walls lie on the same side of the ray to
    // it (a silhouette); a corner along a wall facing the light, or turned away from it, changes nothing a fixed ray
    // would not catch. With the continuation known (`next`), each corner is judged once, at a segment's end; without
    // it, both ends get rays.
    const r2 = lightRadius * lightRadius;
    let corners = 0;
    for (let s = 0; s < segCount && corners + 2 <= MAX_CORNER_RAYS; s++) {
        const seg = segments[s];
        const following = next?.get(seg);
        if (following) {
            if (isSilhouette(ox, oy, seg.a, seg.b, following.b)) corners = addCorner(ox, oy, seg.b, r2, scratch, corners);
        } else {
            corners = addCorner(ox, oy, seg.a, r2, scratch, corners);
            if (corners + 2 <= MAX_CORNER_RAYS) corners = addCorner(ox, oy, seg.b, r2, scratch, corners);
        }
    }
    const cornerAngles = scratch.subarray(0, corners);
    cornerAngles.sort();

    // Merge the fixed rays (already in angle order) with the corner rays
    const dirs = getRayDirections(numRays);
    const step = TWO_PI / numRays;
    let i = 0, j = 0, n = 0;
    while (i < numRays || j < corners) {
        let dx: number, dy: number;
        if (j >= corners || (i < numRays && i * step <= cornerAngles[j])) {
            dx = dirs[i * 2];
            dy = dirs[i * 2 + 1];
            i++;
        } else {
            const a = cornerAngles[j++];
            dx = Math.cos(a);
            dy = Math.sin(a);
        }
        const t = castRay(ox, oy, dx, dy, segments, segCount, lightRadius);
        out[n * 2] = ox + dx * t;
        out[n * 2 + 1] = oy + dy * t;
        n++;
    }
    return n;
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
 * each of the `count` polygon vertices. The slots past `count` (a polygon with fewer corner rays than the capacity)
 * repeat the first vertex, so the fan still closes and the extra triangles are empty. With no polygon (`count` 0)
 * every vertex collapses onto the centre, so the mesh covers nothing, as an empty mask did. `out` holds
 * (slots + 1) * 2 floats.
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
    const firstX = out[2], firstY = out[3];
    for (let k = (count + 1) * 2; k < out.length; k += 2) {
        out[k] = firstX;
        out[k + 1] = firstY;
    }
}
