// Pure (no PIXI / Planck / DOM): the math behind Sentry Echoes (a Sentry's wall hit lights a short stretch of that
// wall for a moment). `EdgeRevealLayer` owns the drawing; this module finds the wall, the stretch and the fade.
import type { LightCollisionData } from '../utils/SpatialGrid';
import { paramOnEdge, type LidarSurface } from './LidarSurface';

/** Squared distance from (px, py) to segment a-b. */
function distSqToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = ax + dx * t - px, cy = ay + dy * t - py;
    return cx * cx + cy * cy;
}

/**
 * Index (into `collision.segments`) of the wall edge closest to (x, y), within `maxDist` meters, or -1.
 * The hit point comes from Planck's contact manifold; Planck's chain child index is not used, because
 * `PhysicsUtils.loopsToVertexRings` may drop vertices, so chain edges and contour edges need not line up.
 * Exact ties keep the lowest index. `scratch` is reused for the grid query (no allocation once grown).
 */
export function nearestEdge(collision: LightCollisionData, x: number, y: number, maxDist: number, scratch: number[]): number {
    const bounds = { minX: x - maxDist, maxX: x + maxDist, minY: y - maxDist, maxY: y + maxDist };
    const segs = collision.segments;
    let count: number;
    if (collision.grid) {
        count = collision.grid.queryIndices(bounds, scratch);
    } else {
        count = 0;
        for (let i = 0; i < segs.length; i++) scratch[count++] = i;
    }
    let best = -1;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < count; i++) {
        const e = scratch[i];
        const { a, b } = segs[e];
        const d = distSqToSegment(x, y, a.x, a.y, b.x, b.y);
        if (d < bestSq || (d === bestSq && (best < 0 || e < best))) {
            best = e;
            bestSq = d;
        }
    }
    return best;
}

/**
 * The wall to light around point (x, y) on edge `edge`: `halfLength` meters either side along its loop, as
 * non-wrapping [from, to] arc-length pairs appended to `out` (1, or 2 where it crosses the loop's start). A loop
 * shorter than 2 x `halfLength` is lit whole. Returns the number of pairs appended.
 */
export function revealRanges(surface: LidarSurface, edge: number, x: number, y: number, halfLength: number, out: number[]): number {
    const k = surface.edgeLoop[edge];
    const L = surface.loopLength[k];
    if (!(L > 0) || !(halfLength > 0)) return 0;
    if (2 * halfLength >= L) {
        out.push(0, L);
        return 1;
    }
    const c = paramOnEdge(surface, edge, x, y);
    const from = c - halfLength;
    const to = c + halfLength;
    if (from < 0) {
        out.push(from + L, L, 0, to);
        return 2;
    }
    if (to > L) {
        out.push(from, L, 0, to - L);
        return 2;
    }
    out.push(from, to);
    return 1;
}

/** Where a live ping was started, and how old it is (seconds). */
export interface PingOrigin {
    readonly x: number;
    readonly y: number;
    readonly age: number;
}

/**
 * True when a new hit at (x, y) should be dropped: a ping younger than `window` seconds started within `distance`
 * meters. A Sentry grazing a wall fires a begin-contact for every chain edge it crosses; without this, each would
 * start its own ping.
 */
export function shouldMerge(pings: readonly PingOrigin[], x: number, y: number, distance: number, window: number): boolean {
    const dSq = distance * distance;
    for (const p of pings) {
        if (p.age >= window) continue;
        const dx = p.x - x, dy = p.y - y;
        if (dx * dx + dy * dy <= dSq) return true;
    }
    return false;
}

/** Ping opacity: `base` for `hold` seconds, then a linear fade to 0 over `fade` seconds. */
export function pingAlpha(age: number, hold: number, fade: number, base: number): number {
    if (age < hold) return base;
    if (!(fade > 0)) return 0;
    return base * Math.max(0, 1 - (age - hold) / fade);
}

/** True once a ping has fully faded. */
export function pingExpired(age: number, hold: number, fade: number): boolean {
    return age >= hold + Math.max(0, fade);
}
