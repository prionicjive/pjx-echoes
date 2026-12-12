// Pure LIDAR scan (no PIXI / Planck / DOM). One pulse casts `numRays` fixed-angle rays once, through
// `SpatialGrid.raycast`, then walks the contour loop between neighbouring hits to find the stretches of wall the
// pulse reveals (as arc-length intervals per loop, see LidarSurface / LidarCoverage). `LidarPulse` only times the
// wavefront and draws the arc; `LidarManager` claims coverage and renders the glows.
import { LidarConfig, type LidarGradient } from '../config/LidarConfig';
import { CollisionUtils } from '../utils/CollisionUtils';
import { lerpColor } from '../utils/ColorMath';
import { getRayDirections } from '../utils/LightPolygon';
import type { GridRayHit, LightCollisionData } from '../utils/SpatialGrid';
import { nextEdge, paramOnEdge, prevEdge, traceLoopInterval, type LidarSurface } from './LidarSurface';

/** A glow vertex: on the wall, with the open-side unit normal there and the pulse's depth colour. Read-only. */
export interface GlowPoint {
    readonly x: number;              // world meters
    readonly y: number;
    readonly nx: number;
    readonly ny: number;
    readonly color: number;          // hex color from the distance to the pulse origin
    /** Opacity multiplier (area reveals grade it with distance); absent = 1. */
    readonly alpha?: number;
}

/** One end of an area reveal's gradient. */
export interface RevealStop {
    color: number;
    alpha: number;
}

/** An area reveal's look: `start` at its centre, `end` at its radius, lerped by distance in between. */
export interface RevealGradient {
    start: RevealStop;
    end: RevealStop;
}

/** A stretch of one loop's wall revealed by a pulse once the wavefront reaches `triggerRadius`. */
export interface ScanStretch {
    readonly loop: number;
    /** Arc length where the stretch starts (travel direction); it may run past the loop's end and wrap. */
    readonly from: number;
    readonly length: number;
    /**
     * Farthest point of the stretch from the origin. Stretches that span more than `LidarConfig.maxRadialSpan` in
     * depth are split into pieces, so a wall nearly parallel to the rays unrolls just behind the wavefront.
     */
    readonly triggerRadius: number;
}

export interface LidarScanResult {
    numRays: number;
    /** Distance along ray i (`maxRadius` when it hit nothing). Ray i points at angle i / numRays * 2π. */
    hitT: Float64Array;
    /** Index into `collision.segments` of the edge ray i hit, or -1. */
    hitEdge: Int32Array;
    /** Revealed stretches sorted by `triggerRadius` (stable). */
    stretches: ScanStretch[];
}

/** Longest wall walk (in edges) between two neighbouring rays before giving up on joining them. */
const MAX_WALK_EDGES = 256;

/**
 * Casts the pulse's rays and finds the wall stretches they reveal.
 *
 * - A hit counts only below `maxRadius` (a wall at exactly `maxRadius` is not tagged). Exact ties go to the
 *   lowest edge index (`SpatialGrid.raycast`; the linear `grid: null` fallback does the same).
 * - Every pair of neighbouring rays (including the last and the first) is handled on its own:
 *   - **Joined:** both rays hit the same loop and the wall between the two hits faces the origin all the way
 *     (its angle seen from the origin only moves from one ray towards the other). The whole wall between them
 *     is revealed, however many contour edges it spans: this is what lights curves continuously.
 *   - **Not joined** (a depth jump, a miss, another loop or wall that turns away): the nearer hit's wall is
 *     followed towards the other ray until it turns away (its silhouette), reaches the other ray or `maxRadius`;
 *     the farther hit's wall is followed back only until the angle where the nearer wall stopped (the rest is in
 *     its shadow). Rays that hit nothing are never bridged.
 * - A stretch whose distance from the origin varies by more than `maxRadialSpan` (a grazing wall) is cut into
 *   equal arc-length pieces no longer than `maxRadialSpan`, each with its own exact trigger, so it is revealed
 *   progressively instead of all at once when the wavefront reaches its far end. The covered wall is the same.
 *   `Infinity` (or a non-positive value) disables the split.
 * - Needs `numRays >= 3` to pair rays (each wedge under 180°); with fewer, only `hitT` / `hitEdge` are filled.
 */
export function scanLidar(
    ox: number,
    oy: number,
    surface: LidarSurface,
    numRays: number = LidarConfig.numRays,
    maxRadius: number = LidarConfig.maxRadius,
    maxRadialSpan: number = LidarConfig.maxRadialSpan
): LidarScanResult {
    const hitT = new Float64Array(numRays);
    const hitEdge = new Int32Array(numRays);
    castRays(ox, oy, surface.collision, numRays, maxRadius, hitT, hitEdge);
    const span = maxRadialSpan > 0 ? maxRadialSpan : Infinity;
    const stretches = numRays >= 3 ? findStretches(ox, oy, surface, numRays, maxRadius, span, hitT, hitEdge) : [];
    stretches.sort((a, b) => a.triggerRadius - b.triggerRadius);
    return { numRays, hitT, hitEdge, stretches };
}

function castRays(
    ox: number, oy: number, collision: LightCollisionData, numRays: number, maxR: number,
    hitT: Float64Array, hitEdge: Int32Array
): void {
    const dirs = getRayDirections(numRays);
    const grid = collision.grid;
    const segments = collision.segments;
    const hit: GridRayHit = { t: 0, index: 0 };

    for (let i = 0; i < numRays; i++) {
        const dx = dirs[i * 2];
        const dy = dirs[i * 2 + 1];
        let t = maxR;
        let edge = -1;
        if (grid) {
            // `t < maxR`: raycast accepts t === maxT, the LIDAR never tagged a wall exactly at its reach.
            if (grid.raycast(ox, oy, dx, dy, maxR, hit) && hit.t < maxR) {
                t = hit.t;
                edge = hit.index;
            }
        } else {
            for (let s = 0; s < segments.length; s++) {
                const seg = segments[s];
                const st = CollisionUtils.raySegmentT(ox, oy, dx, dy, seg.a.x, seg.a.y, seg.b.x, seg.b.y, t);
                if (st >= 0 && st < t) {
                    t = st;
                    edge = s;
                }
            }
        }
        hitT[i] = t;
        hitEdge[i] = edge;
    }
}

/** Where a wall walk ended and what it covered. */
interface WalkResult {
    edge: number;
    x: number;
    y: number;
    /** Arc length walked. */
    length: number;
    /** Farthest walked point from the origin. */
    maxDist: number;
    /** Nearest walked point to the origin (anywhere along the walked edges, not only at vertices). */
    minDist: number;
    /** The walk arrived at the target hit (only when one was given). */
    reached: boolean;
}

/**
 * Walks the wall from (x, y) on edge `e`, turning the view angle in direction `sigma` (+1 = towards higher ray
 * index; for a wall facing the origin that is against travel order, so +1 walks to previous edges).
 *
 * Stops at the target hit (`targetEdge`, (tx, ty)), where the wall turns away from the origin (silhouette),
 * where it crosses the limit direction (lx, ly) from the origin, at `maxR`, or after MAX_WALK_EDGES.
 */
function walkWall(
    s: LidarSurface, ox: number, oy: number, e: number, x: number, y: number, sigma: number,
    targetEdge: number, tx: number, ty: number,
    lx: number, ly: number, maxR: number,
    out: WalkResult
): WalkResult {
    const segs = s.collision.segments;
    let cx = x, cy = y;
    let ce = e;
    let length = 0;
    let maxDist = Math.hypot(cx - ox, cy - oy);
    let minDist = maxDist;
    out.reached = false;
    for (let steps = 0; ; steps++) {
        const toTarget = ce === targetEdge;
        let vx: number, vy: number;
        if (toTarget) { vx = tx; vy = ty; }
        else if (sigma > 0) { vx = segs[ce].a.x; vy = segs[ce].a.y; }
        else { vx = segs[ce].b.x; vy = segs[ce].b.y; }

        const wx = cx - ox, wy = cy - oy;
        const px = vx - ox, py = vy - oy;
        // Silhouette: the wall turns away from the origin here (angle moves back)
        const turn = (wx * py - wy * px) * sigma;
        if (turn < -1e-9 * Math.hypot(wx, wy) * Math.hypot(px, py)) break;

        // Clip the step at the limit direction and at maxRadius (smallest fraction wins)
        // A clip always ends the walk, even when its fraction rounds to 1 (else it would go on from the clip point).
        const dx = vx - cx, dy = vy - cy;
        let f = 1;
        let clipped = false;
        if (!toTarget && (lx !== 0 || ly !== 0) && (lx * py - ly * px) * sigma > 0) {
            const den = lx * dy - ly * dx;
            const fl = den !== 0 ? -(lx * wy - ly * wx) / den : 0;
            f = Math.min(f, Math.max(0, Math.min(1, fl)));
            clipped = true;
        }
        if (!toTarget && px * px + py * py > maxR * maxR) {
            const a = dx * dx + dy * dy;
            const b = 2 * (wx * dx + wy * dy);
            const c = wx * wx + wy * wy - maxR * maxR;
            const disc = b * b - 4 * a * c;
            const fr = a > 0 && disc >= 0 ? (-b + Math.sqrt(disc)) / (2 * a) : 0;
            f = Math.min(f, Math.max(0, Math.min(1, fr)));
            clipped = true;
        }
        const nx = cx + dx * f, ny = cy + dy * f;
        // Nearest point of the step [c, n] to the origin (foot of the perpendicular, clamped to the step)
        const sx = nx - cx, sy = ny - cy;
        const ss = sx * sx + sy * sy;
        const u = ss > 0 ? Math.max(0, Math.min(1, -(wx * sx + wy * sy) / ss)) : 0;
        minDist = Math.min(minDist, Math.hypot(wx + sx * u, wy + sy * u));
        length += Math.hypot(nx - cx, ny - cy);
        cx = nx; cy = ny;
        maxDist = Math.max(maxDist, Math.hypot(cx - ox, cy - oy));
        if (clipped) break;
        if (toTarget) { out.reached = true; break; }
        if (steps >= MAX_WALK_EDGES) break;
        ce = sigma > 0 ? prevEdge(s, ce) : nextEdge(s, ce);
    }
    out.edge = ce;
    out.x = cx;
    out.y = cy;
    out.length = length;
    // `Math.hypot` of a point clipped to maxR can come out an ulp above it; triggers never exceed the reach
    out.maxDist = Math.min(maxR, maxDist);
    out.minDist = minDist;
    return out;
}

/**
 * Pushes `length` meters of loop wall starting at arc length `from` on edge `e` (travel direction, may wrap past
 * the loop's end) as `n` equal arc-length pieces. A piece no longer than the radial limit cannot span more than
 * that in distance (triangle inequality). Distance from the origin is convex along each edge, so a piece's trigger
 * is the max over its two ends and the loop vertices between them: exactly the points `traceLoopInterval` draws.
 */
function pushSplit(
    s: LidarSurface, ox: number, oy: number, e: number, from: number, length: number, n: number, maxR: number,
    out: ScanStretch[]
): void {
    const segs = s.collision.segments;
    const loop = s.edgeLoop[e];
    const L = s.loopLength[loop];
    // Edge e covers [edgeStart, edgeStart + edgeLength[e]] of the stretch's arc length, which keeps growing past
    // the loop's end when the stretch wraps (as `from` + `length` does)
    let edgeStart = s.edgeParam[e];
    const end = from + length;
    /** Distance from the origin of the point at unwrapped arc length p on the current edge. */
    const distAt = (p: number) => {
        const { a, b } = segs[e];
        const len = s.edgeLength[e];
        const f = len > 0 ? Math.min(1, Math.max(0, (p - edgeStart) / len)) : 0;
        return Math.hypot(a.x + (b.x - a.x) * f - ox, a.y + (b.y - a.y) * f - oy);
    };
    let start = from;
    let startDist = distAt(start);
    for (let k = 1; k <= n; k++) {
        const stop = k === n ? end : from + (length * k) / n;
        let trigger = startDist;
        // Loop vertices strictly inside (start, stop): the end of each edge the piece runs past
        while (edgeStart + s.edgeLength[e] < stop) {
            const { b } = segs[e];
            trigger = Math.max(trigger, Math.hypot(b.x - ox, b.y - oy));
            edgeStart += s.edgeLength[e];
            e = nextEdge(s, e);
        }
        const stopDist = distAt(stop);
        trigger = Math.min(maxR, Math.max(trigger, stopDist));
        // Pieces past the seam start back on the loop (`from` stays in [0, L], as for unsplit stretches)
        if (stop > start) out.push({ loop, from: start >= L ? start - L : start, length: stop - start, triggerRadius: trigger });
        start = stop;
        startDist = stopDist;
    }
}

function findStretches(
    ox: number, oy: number, s: LidarSurface, numRays: number, maxR: number, maxSpan: number,
    hitT: Float64Array, hitEdge: Int32Array
): ScanStretch[] {
    const dirs = getRayDirections(numRays);
    const stretches: ScanStretch[] = [];
    const walk: WalkResult = { edge: 0, x: 0, y: 0, length: 0, maxDist: 0, minDist: 0, reached: false };

    /**
     * Records the walk from (x, y) on edge e as a stretch (sigma +1 walked against travel order), split into
     * pieces when its distance from the origin varies by more than `maxSpan`.
     */
    const record = (e: number, x: number, y: number, sigma: number, r: WalkResult) => {
        if (r.length <= 0) return;
        const startEdge = sigma > 0 ? r.edge : e;
        const from = sigma > 0 ? paramOnEdge(s, r.edge, r.x, r.y) : paramOnEdge(s, e, x, y);
        if (r.maxDist - r.minDist <= maxSpan) {
            stretches.push({ loop: s.edgeLoop[e], from, length: r.length, triggerRadius: r.maxDist });
            return;
        }
        pushSplit(s, ox, oy, startEdge, from, r.length, Math.ceil(r.length / maxSpan), maxR, stretches);
    };

    for (let i = 0; i < numRays; i++) {
        const j = i + 1 === numRays ? 0 : i + 1;
        const ei = hitEdge[i], ej = hitEdge[j];
        if (ei < 0 && ej < 0) continue;
        const ax = ox + dirs[i * 2] * hitT[i], ay = oy + dirs[i * 2 + 1] * hitT[i];
        const bx = ox + dirs[j * 2] * hitT[j], by = oy + dirs[j * 2 + 1] * hitT[j];

        if (ei >= 0 && ej >= 0 && s.edgeLoop[ei] === s.edgeLoop[ej]) {
            // Limit at ray j: a wall that passes that ray anywhere but at its hit is hidden behind it
            walkWall(s, ox, oy, ei, ax, ay, +1, ej, bx, by, dirs[j * 2], dirs[j * 2 + 1], maxR, walk);
            if (walk.reached) {
                record(ei, ax, ay, +1, walk);
                continue;
            }
        }

        // Not joined: the nearer wall runs to its silhouette, the farther one only out of that wall's shadow
        const iNear = ej < 0 || (ei >= 0 && hitT[i] <= hitT[j]);
        const [ne, nx, ny, nSigma, fe, fx, fy] = iNear
            ? [ei, ax, ay, +1, ej, bx, by]
            : [ej, bx, by, -1, ei, ax, ay];
        const toward = iNear ? j : i;
        walkWall(s, ox, oy, ne, nx, ny, nSigma, -1, 0, 0, dirs[toward * 2], dirs[toward * 2 + 1], maxR, walk);
        record(ne, nx, ny, nSigma, walk);
        if (fe >= 0) {
            // Shadow edge = direction to where the nearer walk stopped (the nearer ray itself if it stopped at the origin)
            let lx = walk.x - ox, ly = walk.y - oy;
            if (lx === 0 && ly === 0) {
                const nearRay = iNear ? i : j;
                lx = dirs[nearRay * 2];
                ly = dirs[nearRay * 2 + 1];
            }
            walkWall(s, ox, oy, fe, fx, fy, -nSigma, -1, 0, 0, lx, ly, maxR, walk);
            record(fe, fx, fy, -nSigma, walk);
        }
    }
    return stretches;
}

/**
 * Glow polyline for arc lengths `from`..`to` of loop k (no wrap), coloured by distance from the pulse origin.
 * Curves come out as their chords (never PIXI arcs).
 */
export function traceGlow(
    s: LidarSurface, k: number, from: number, to: number, ox: number, oy: number,
    maxRadius: number = LidarConfig.maxRadius, gradient: LidarGradient = LidarConfig.colorGradient,
): GlowPoint[] {
    return traceLoopInterval(s, k, from, to).map(p => ({
        x: p.x, y: p.y, nx: p.nx, ny: p.ny,
        color: sampleLidarGradient(Math.hypot(p.x - ox, p.y - oy) / maxRadius, gradient),
    }));
}

/**
 * Glow polyline for arc lengths `from`..`to` of loop k (no wrap) for an area reveal centred at (ox, oy): each point's
 * colour and opacity from `gradient` at its distance over `radius` (the Stalker's death and clear reveals).
 */
export function traceGradientGlow(
    s: LidarSurface, k: number, from: number, to: number, ox: number, oy: number, radius: number, gradient: Readonly<RevealGradient>
): GlowPoint[] {
    return traceLoopInterval(s, k, from, to).map(p => {
        const stop = sampleRevealGradient(Math.hypot(p.x - ox, p.y - oy) / radius, gradient);
        return { x: p.x, y: p.y, nx: p.nx, ny: p.ny, color: stop.color, alpha: stop.alpha };
    });
}

/** An area reveal's colour and opacity at distance ratio `t` (0 = centre, 1 = radius; clamped, NaN = centre). */
export function sampleRevealGradient(t: number, g: Readonly<RevealGradient>): RevealStop {
    const k = t > 0 ? Math.min(1, t) : 0;
    return { color: lerpColor(g.start.color, g.end.color, k), alpha: g.start.alpha * (1 - k) + g.end.alpha * k };
}

/** Splits a stretch that may wrap past its loop's end into [from, to] pairs (no wrap) appended to `out`. */
export function stretchRanges(s: LidarSurface, st: ScanStretch, out: number[]): number {
    const L = s.loopLength[st.loop];
    if (!(L > 0) || !(st.length > 0)) return 0;
    const from = ((st.from % L) + L) % L;
    const len = Math.min(st.length, L);
    if (from + len <= L) { out.push(from, from + len); return 1; }
    out.push(from, L, 0, from + len - L);
    return 2;
}

/** LIDAR color at depth ratio `t` (0 = origin, 1 = max radius) from `stops` (`LidarConfig.colorGradient` by default). */
export function sampleLidarGradient(t: number, stops: LidarGradient = LidarConfig.colorGradient): number {
    if (t <= stops[0].t) return stops[0].color;
    if (t >= stops[stops.length - 1].t) return stops[stops.length - 1].color;

    for (let i = 0; i < stops.length - 1; i++) {
        if (t >= stops[i].t && t <= stops[i + 1].t) {
            const localT = (t - stops[i].t) / (stops[i + 1].t - stops[i].t);
            return lerpColor(stops[i].color, stops[i + 1].color, localT);
        }
    }
    return stops[stops.length - 1].color;
}

/**
 * Runs of consecutive rays still open at `radius` (`hitT[i] >= radius`), i.e. where the wavefront arc is drawn.
 * Writes [start, length] pairs into `out` (caller-owned, at least numRays + 2 entries) and returns the run count.
 * Ray indices of a run are start, start + 1, ... modulo numRays. Same runs and order as the original LidarPulse:
 * when both ray 0 and the last ray are open (and not every ray is), the run that wraps past the last ray comes
 * first; a fully open circle is one run 0..numRays-1 (not closed).
 */
export function findOpenArcRuns(hitT: Float64Array, radius: number, out: Int32Array): number {
    const n = hitT.length;
    if (n === 0) return 0;
    let leadEnd = 0;
    while (leadEnd < n && hitT[leadEnd] >= radius) leadEnd++;
    if (leadEnd === n) {
        out[0] = 0;
        out[1] = n;
        return 1;
    }

    let runs = 0;
    let from = 0;
    let to = n;
    if (leadEnd > 0 && hitT[n - 1] >= radius) {
        let trailStart = n - 1;
        while (hitT[trailStart - 1] >= radius) trailStart--; // stops above leadEnd: ray leadEnd is closed
        out[0] = trailStart;
        out[1] = n - trailStart + leadEnd;
        runs = 1;
        from = leadEnd;
        to = trailStart;
    }
    for (let i = from; i < to; i++) {
        if (hitT[i] < radius) continue;
        const start = i;
        while (i + 1 < to && hitT[i + 1] >= radius) i++;
        out[runs * 2] = start;
        out[runs * 2 + 1] = i - start + 1;
        runs++;
    }
    return runs;
}
