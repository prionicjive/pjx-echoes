// Pure (no PIXI / Planck / DOM): the math behind Sentry Echoes (a Sentry's wall hit lights the continuous wall it
// hit, out to a reach, for a moment). `EdgeRevealLayer` owns the drawing; this module finds the wall, the stretch and the fade.
import type { LightCollisionData } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';
import { nextEdge, openNormal, paramOnEdge, prevEdge, type LidarSurface } from './LidarSurface';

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

/** True when (ox, oy) is on the open side of edge e's line: the wall there faces that point. */
function faces(s: LidarSurface, e: number, ox: number, oy: number, n: Point): boolean {
    const { a } = s.collision.segments[e];
    openNormal(s, e, n);
    return n.x * (ox - a.x) + n.y * (oy - a.y) > 0;
}

/**
 * The continuous wall a Sentry hit, to light around point (x, y) on edge `edge`: the wall is followed both ways from
 * the hit along its loop for up to `reach` meters, and stops early at an outside corner, where the wall turns away
 * from the Sentry's centre (ox, oy) (its silhouette, the rule LIDAR's wall walk uses). Inside corners and pockets,
 * which still face the Sentry, carry on, and so do staircase diagonals. The hit edge is always lit. A stop lands on
 * an edge boundary, so on a rounded corner it is at most one chord (~0.16 m) from the exact silhouette.
 *
 * Appends non-wrapping [from, to] arc-length pairs to `out` (1, or 2 where the run crosses the loop's start; the
 * whole loop when the run goes all the way round) and returns how many.
 */
export function wallRunRanges(
    s: LidarSurface, edge: number, x: number, y: number, ox: number, oy: number, reach: number, out: number[],
): number {
    const k = s.edgeLoop[edge];
    const L = s.loopLength[k];
    if (!(L > 0) || !(reach > 0)) return 0;
    const edgesInLoop = s.loopStart[k + 1] - s.loopStart[k];
    const n = { x: 0, y: 0 };
    const c = paramOnEdge(s, edge, x, y);

    // Forward (travel direction): from the hit to the end of its edge, then whole edges while they face the Sentry
    let fwd = s.edgeParam[edge] + s.edgeLength[edge] - c;
    for (let e = nextEdge(s, edge), i = 1; fwd < reach && i < edgesInLoop; e = nextEdge(s, e), i++) {
        if (s.edgeLength[e] > 0 && !faces(s, e, ox, oy, n)) break;
        fwd += s.edgeLength[e];
    }
    // Backward: from the hit to the start of its edge, then whole edges the same way
    let back = c - s.edgeParam[edge];
    for (let e = prevEdge(s, edge), i = 1; back < reach && i < edgesInLoop; e = prevEdge(s, e), i++) {
        if (s.edgeLength[e] > 0 && !faces(s, e, ox, oy, n)) break;
        back += s.edgeLength[e];
    }
    fwd = Math.min(fwd, reach);
    back = Math.min(back, reach);

    if (fwd + back >= L) {
        out.push(0, L);
        return 1;
    }
    const from = c - back;
    const to = c + fwd;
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
