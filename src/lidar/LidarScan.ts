// Pure LIDAR scan (no PIXI / Planck / DOM). One pulse casts `numRays` fixed-angle rays once, through
// `SpatialGrid.raycast`, and turns runs of rays that hit the same wall edge into glow segments.
// `LidarPulse` only times the wavefront and draws the arc; `LidarManager` renders the glows.
import { LidarConfig } from '../config/LidarConfig';
import { CollisionUtils } from '../utils/CollisionUtils';
import { lerpColor } from '../utils/ColorMath';
import { getRayDirections } from '../utils/LightPolygon';
import type { GridRayHit, LightCollisionData } from '../utils/SpatialGrid';
import type { Point, Segment } from '../utils/types';

/**
 * A glow endpoint. Read-only because neighbouring glows share the endpoint of the ray between them (and every
 * glow on one wall edge shares its normal): changing one in place would move the others too.
 */
export interface GlowPoint {
    readonly position: Readonly<Point>;   // world meters
    readonly color: number;               // hex color from the ray depth at this point
}

/** Outward unit normal of a wall edge (toward the origin side), shared by the glows on that edge. */
export type GlowNormal = Readonly<{ x: number; y: number }>;

/** One glow: 2 points along a wall, activated once the wavefront reaches `triggerRadius`. */
interface ScanGlow {
    readonly points: readonly GlowPoint[];
    readonly triggerRadius: number;
    readonly normal: GlowNormal;
}

export interface LidarScanResult {
    numRays: number;
    /** Distance along ray i (`maxRadius` when it hit nothing). Ray i points at angle i / numRays * 2π. */
    hitT: Float64Array;
    /** Index into `collision.segments` of the edge ray i hit, or -1. Contours map it to a piece via `edgePiece`. */
    hitEdge: Int32Array;
    /** Glows sorted by `triggerRadius` (stable). Points and normals are shared between glows: read-only. */
    glows: ScanGlow[];
}

/** Half-length (meters) of the glow given to a wall edge that only one ray hit. */
const SINGLE_RAY_HALF_LENGTH = 0.05;

/**
 * Casts the pulse's rays and builds its glows.
 *
 * - A hit counts only below `maxRadius` (a wall at exactly `maxRadius` is not tagged). Exact ties go to the
 *   lowest edge index (`SpatialGrid.raycast`; the linear `grid: null` fallback does the same).
 * - Consecutive rays that hit the same edge form a group; each consecutive ray pair in a group becomes one glow
 *   (`triggerRadius` = the farther of the two), and a one-ray group gets a short glow along its edge.
 * - If the first and last groups hit the same edge they are merged (last group's rays first), even when rays
 *   that hit nothing lie between them; that group is emitted first. This matches the original LidarPulse
 *   exactly (pinned by LidarScan.golden.test.ts).
 */
export function scanLidar(
    ox: number,
    oy: number,
    collision: LightCollisionData,
    numRays: number = LidarConfig.numRays,
    maxRadius: number = LidarConfig.maxRadius
): LidarScanResult {
    const hitT = new Float64Array(numRays);
    const hitEdge = new Int32Array(numRays);
    castRays(ox, oy, collision, numRays, maxRadius, hitT, hitEdge);
    const glows = buildGlows(ox, oy, collision.segments, numRays, maxRadius, hitT, hitEdge);
    glows.sort((a, b) => a.triggerRadius - b.triggerRadius);
    return { numRays, hitT, hitEdge, glows };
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

function buildGlows(
    ox: number, oy: number, segments: readonly Segment[], numRays: number, maxR: number,
    hitT: Float64Array, hitEdge: Int32Array
): ScanGlow[] {
    const glows: ScanGlow[] = [];
    if (numRays === 0) return glows;
    const dirs = getRayDirections(numRays);

    // Groups as inclusive ray ranges [start, end] of one edge.
    const groupStart: number[] = [];
    const groupEnd: number[] = [];
    for (let i = 0; i < numRays; i++) {
        const edge = hitEdge[i];
        if (edge < 0) continue;
        const n = groupStart.length;
        if (n > 0 && groupEnd[n - 1] === i - 1 && hitEdge[i - 1] === edge) groupEnd[n - 1] = i;
        else { groupStart.push(i); groupEnd.push(i); }
    }
    let groupCount = groupStart.length;
    const last = groupCount - 1;
    const wrap = groupCount >= 2 && hitEdge[groupStart[0]] === hitEdge[groupStart[last]];
    if (wrap) groupCount--; // the last group is emitted as the head of the first

    // One GlowPoint per hit ray, shared by the (at most two) glows that end on it.
    const points: (GlowPoint | undefined)[] = new Array(numRays);
    const pointAt = (i: number): GlowPoint => points[i] ??= {
        position: { x: ox + dirs[i * 2] * hitT[i], y: oy + dirs[i * 2 + 1] * hitT[i] },
        color: sampleLidarGradient(hitT[i] / maxR),
    };

    for (let g = 0; g < groupCount; g++) {
        const seg = segments[hitEdge[groupStart[g]]];
        const normal = outwardNormal(seg, ox, oy);
        // Ray sequence of this group: for the merged wrap group, the last group's rays then the first's.
        let prev = -1;
        const visit = (i: number) => {
            if (prev >= 0) {
                glows.push({ points: [pointAt(prev), pointAt(i)], triggerRadius: Math.max(hitT[prev], hitT[i]), normal });
            }
            prev = i;
        };
        if (g === 0 && wrap) for (let i = groupStart[last]; i <= groupEnd[last]; i++) visit(i);
        for (let i = groupStart[g]; i <= groupEnd[g]; i++) visit(i);

        const single = !(g === 0 && wrap) && groupStart[g] === groupEnd[g];
        if (single) pushSingleRayGlow(glows, seg, pointAt(groupStart[g]), hitT[groupStart[g]], normal);
    }
    return glows;
}

/** A wall edge hit by one ray only: a short glow along the edge, centred on the hit. */
function pushSingleRayGlow(glows: ScanGlow[], seg: Segment, hit: GlowPoint, t: number, normal: GlowNormal): void {
    const sdx = seg.b.x - seg.a.x;
    const sdy = seg.b.y - seg.a.y;
    const sLen = Math.sqrt(sdx * sdx + sdy * sdy);
    if (sLen <= 0) return;
    const nx = (sdx / sLen) * SINGLE_RAY_HALF_LENGTH;
    const ny = (sdy / sLen) * SINGLE_RAY_HALF_LENGTH;
    const { x, y } = hit.position;
    glows.push({
        points: [
            { position: { x: x - nx, y: y - ny }, color: hit.color },
            { position: { x: x + nx, y: y + ny }, color: hit.color },
        ],
        triggerRadius: t,
        normal,
    });
}

/** Unit normal of the edge, flipped to the side of (ox, oy) (open space, where the stroke is pushed). */
function outwardNormal(seg: Segment, ox: number, oy: number): GlowNormal {
    const sdx = seg.b.x - seg.a.x;
    const sdy = seg.b.y - seg.a.y;
    const sLen = Math.sqrt(sdx * sdx + sdy * sdy);
    if (sLen === 0) return { x: 0, y: -1 };
    const n1x = -sdy / sLen;
    const n1y = sdx / sLen;
    const midX = (seg.a.x + seg.b.x) / 2;
    const midY = (seg.a.y + seg.b.y) / 2;
    const dot = n1x * (ox - midX) + n1y * (oy - midY);
    return dot >= 0 ? { x: n1x, y: n1y } : { x: -n1x, y: -n1y };
}

/** LIDAR color at depth ratio `t` (0 = origin, 1 = max radius) from `LidarConfig.colorGradient`. */
export function sampleLidarGradient(t: number): number {
    const stops = LidarConfig.colorGradient;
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
