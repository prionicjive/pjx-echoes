// Pure (no PIXI / Planck / DOM): the math behind local wall reveals. Sentry Echoes (a Sentry's wall hit lights the
// continuous wall it hit, out to a reach, for a moment; `EdgeRevealLayer` draws it) and the Stalker's death reveal
// (every wall within a radius, through rock, mapped as LIDAR coverage; `LidarManager.revealArea` draws it).
import type { LightCollisionData } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';
import type { ScanStretch } from './LidarScan';
import { edgeAtParam, nextEdge, openNormal, paramOnEdge, prevEdge, type LidarSurface } from './LidarSurface';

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

/** Pieces shorter than this (meters of arc length) are dropped, and gaps up to it are merged. */
const RANGE_EPS = 1e-6;

/**
 * Every wall within `radius` of (cx, cy), through rock: appends `[loop, from, length]` triples to `out` (arc length;
 * `from` in [0, loopLength), `from + length` may run past the loop's end and wrap, a whole loop is `[k, 0, L]`) and
 * returns how many. Each edge is clipped to the circle exactly (a tangent touch is not a piece), neighbouring pieces
 * merge, and a run across a loop's start comes out as one wrapping range. `scratch` is reused for the grid query.
 */
export function edgesInCircle(s: LidarSurface, cx: number, cy: number, radius: number, out: number[], scratch: number[]): number {
    if (!(radius > 0)) return 0;
    const segs = s.collision.segments;
    let count: number;
    if (s.collision.grid) {
        count = s.collision.grid.queryIndices({ minX: cx - radius, maxX: cx + radius, minY: cy - radius, maxY: cy + radius }, scratch);
    } else {
        count = 0;
        for (let i = 0; i < segs.length; i++) scratch[count++] = i;
    }

    // Clip each edge to the circle: |a + t (b - a) - c|^2 = r^2
    const pieces: [loop: number, from: number, to: number][] = [];
    const rSq = radius * radius;
    for (let i = 0; i < count; i++) {
        const e = scratch[i];
        const len = s.edgeLength[e];
        if (!(len > 0)) continue;
        const { a, b } = segs[e];
        const dx = b.x - a.x, dy = b.y - a.y;
        const fx = a.x - cx, fy = a.y - cy;
        const A = dx * dx + dy * dy;
        const B = 2 * (fx * dx + fy * dy);
        const C = fx * fx + fy * fy - rSq;
        const disc = B * B - 4 * A * C;
        if (!(disc > 0)) continue;
        const sq = Math.sqrt(disc);
        const t0 = Math.max(0, (-B - sq) / (2 * A));
        const t1 = Math.min(1, (-B + sq) / (2 * A));
        if ((t1 - t0) * len <= RANGE_EPS) continue;
        pieces.push([s.edgeLoop[e], s.edgeParam[e] + t0 * len, s.edgeParam[e] + t1 * len]);
    }
    if (pieces.length === 0) return 0;
    pieces.sort((p, q) => p[0] - q[0] || p[1] - q[1]);

    let written = 0;
    let i = 0;
    while (i < pieces.length) {
        // One loop at a time: merge touching pieces into ranges
        const k = pieces[i][0];
        const L = s.loopLength[k];
        const ranges: number[] = [];
        for (; i < pieces.length && pieces[i][0] === k; i++) {
            const [, from, to] = pieces[i];
            const last = ranges.length - 2;
            if (last >= 0 && from <= ranges[last + 1] + RANGE_EPS) ranges[last + 1] = Math.max(ranges[last + 1], to);
            else ranges.push(from, to);
        }
        const n = ranges.length / 2;
        if (n === 1 && ranges[0] <= RANGE_EPS && ranges[1] >= L - RANGE_EPS) {
            out.push(k, 0, L);
            written++;
            continue;
        }
        // A run across the loop's start: the last range joins the first
        let first = 0;
        if (n > 1 && ranges[0] <= RANGE_EPS && ranges[ranges.length - 1] >= L - RANGE_EPS) {
            const from = ranges[ranges.length - 2];
            out.push(k, from, L - from + ranges[1]);
            written++;
            first = 1;
            ranges.length -= 2;
        }
        for (let r = first; r < ranges.length / 2; r++) {
            out.push(k, ranges[r * 2], ranges[r * 2 + 1] - ranges[r * 2]);
            written++;
        }
    }
    return written;
}

/** Nearest distance from (cx, cy) to loop k's wall between arc lengths a and b (0 <= a < b <= loopLength, no wrap). */
function nearestOnInterval(s: LidarSurface, k: number, a: number, b: number, cx: number, cy: number): number {
    const segs = s.collision.segments;
    const end = s.loopStart[k + 1];
    let best = Infinity;
    for (let e = edgeAtParam(s, k, a); e < end && s.edgeParam[e] < b; e++) {
        const len = s.edgeLength[e];
        if (!(len > 0)) continue;
        const { a: p, b: q } = segs[e];
        const f0 = Math.max(0, (a - s.edgeParam[e]) / len);
        const f1 = Math.min(1, (b - s.edgeParam[e]) / len);
        if (f1 < f0) continue;
        const ax = p.x + (q.x - p.x) * f0, ay = p.y + (q.y - p.y) * f0;
        const bx = p.x + (q.x - p.x) * f1, by = p.y + (q.y - p.y) * f1;
        best = Math.min(best, distSqToSegment(cx, cy, ax, ay, bx, by));
    }
    return Math.sqrt(best);
}

/**
 * The ranges from `edgesInCircle` as stretches for a `LidarWavefront` centred on (cx, cy): each range is cut into
 * equal pieces no longer than `maxPiece` (none when it is not positive and finite), each triggered at its nearest
 * distance from the centre, so a ring growing from the centre reveals the wall it touches. Sorted by trigger (stable).
 */
export function revealStretches(
    s: LidarSurface, ranges: readonly number[], count: number, cx: number, cy: number, maxPiece: number,
): ScanStretch[] {
    const out: ScanStretch[] = [];
    for (let r = 0; r < count; r++) {
        const loop = ranges[r * 3], from = ranges[r * 3 + 1], length = ranges[r * 3 + 2];
        const L = s.loopLength[loop];
        if (!(length > 0) || !(L > 0)) continue;
        const n = maxPiece > 0 && Number.isFinite(maxPiece) ? Math.max(1, Math.ceil(length / maxPiece)) : 1;
        for (let p = 0; p < n; p++) {
            const a = from + (length * p) / n;
            const b = p === n - 1 ? from + length : from + (length * (p + 1)) / n;
            // Distance over the piece, split where it crosses the loop's start
            const a0 = a % L;
            const trigger = a0 + (b - a) <= L
                ? nearestOnInterval(s, loop, a0, a0 + (b - a), cx, cy)
                : Math.min(nearestOnInterval(s, loop, a0, L, cx, cy), nearestOnInterval(s, loop, 0, a0 + (b - a) - L, cx, cy));
            out.push({ loop, from: a0, length: b - a, triggerRadius: trigger });
        }
    }
    return out.sort((p, q) => p.triggerRadius - q.triggerRadius);
}
