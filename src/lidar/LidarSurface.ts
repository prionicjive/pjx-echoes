// Pure (no PIXI / Planck / DOM): the cave's contour loops as the LIDAR sees them. Every wall edge knows its loop,
// its neighbours along the loop and its arc-length position, so the scan can walk the wall between two ray hits
// and the coverage can store what was revealed as intervals of arc length per loop.
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { createLightCollisionData, type LightCollisionData } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';

export interface LidarSurface {
    /** Raycast data over the same edges (index e here is index e there). */
    readonly collision: LightCollisionData;
    /** Loop of edge e. */
    readonly edgeLoop: Int32Array;
    /** Edges of loop k are `loopStart[k] .. loopStart[k + 1] - 1`, in travel order (wall on the right, y-down). */
    readonly loopStart: Int32Array;
    /** Arc length from the loop's first vertex to edge e's start point. */
    readonly edgeParam: Float64Array;
    readonly edgeLength: Float64Array;
    /** Perimeter of loop k. */
    readonly loopLength: Float64Array;
}

/**
 * Builds the surface from contour output (`edges` in loop order, one edge per loop vertex). Pass the level's
 * existing `collision` to share its grid; it must index the same `edges`.
 */
export function buildLidarSurface(
    contours: Pick<ContourGeometry, 'edges' | 'loops'>,
    collision: LightCollisionData = createLightCollisionData(contours.edges),
): LidarSurface {
    const { edges, loops } = contours;
    if (collision.segments.length !== edges.length) throw new Error('buildLidarSurface: collision does not index these edges');
    const edgeLoop = new Int32Array(edges.length);
    const loopStart = new Int32Array(loops.length + 1);
    const edgeParam = new Float64Array(edges.length);
    const edgeLength = new Float64Array(edges.length);
    const loopLength = new Float64Array(loops.length);
    let e = 0;
    for (let k = 0; k < loops.length; k++) {
        loopStart[k] = e;
        let s = 0;
        for (let j = 0; j < loops[k].vertices.length; j++, e++) {
            const { a, b } = edges[e];
            edgeLoop[e] = k;
            edgeParam[e] = s;
            edgeLength[e] = Math.hypot(b.x - a.x, b.y - a.y);
            s += edgeLength[e];
        }
        loopLength[k] = s;
    }
    loopStart[loops.length] = e;
    if (e !== edges.length) throw new Error('buildLidarSurface: loop vertex counts do not match the edge count');
    return { collision, edgeLoop, loopStart, edgeParam, edgeLength, loopLength };
}

/** Next edge along the loop (travel direction). */
export function nextEdge(s: LidarSurface, e: number): number {
    const k = s.edgeLoop[e];
    return e + 1 === s.loopStart[k + 1] ? s.loopStart[k] : e + 1;
}

/** Previous edge along the loop. */
export function prevEdge(s: LidarSurface, e: number): number {
    const k = s.edgeLoop[e];
    return e === s.loopStart[k] ? s.loopStart[k + 1] - 1 : e - 1;
}

/** Arc-length position on its loop of point (x, y), which lies on edge e. */
export function paramOnEdge(s: LidarSurface, e: number, x: number, y: number): number {
    const a = s.collision.segments[e].a;
    return s.edgeParam[e] + Math.min(s.edgeLength[e], Math.hypot(x - a.x, y - a.y));
}

/** Edge of loop k containing arc-length `param` (0 <= param <= loopLength[k]); binary search. */
export function edgeAtParam(s: LidarSurface, k: number, param: number): number {
    let lo = s.loopStart[k];
    let hi = s.loopStart[k + 1] - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (s.edgeParam[mid] <= param) lo = mid; else hi = mid - 1;
    }
    return lo;
}

/** Unit normal of edge e on its open side (left of travel in y-down coordinates, where the wall is on the right). */
export function openNormal(s: LidarSurface, e: number, out: Point): Point {
    const { a, b } = s.collision.segments[e];
    const len = s.edgeLength[e];
    if (len === 0) { out.x = 0; out.y = -1; return out; }
    out.x = (b.y - a.y) / len;
    out.y = -(b.x - a.x) / len;
    return out;
}

/** A point along a traced wall stretch, with the open-side normal there (averaged at a vertex between two edges). */
export interface TracedPoint { x: number; y: number; nx: number; ny: number }

/**
 * The wall of loop k from arc length `from` to `to` (0 <= from < to <= loopLength[k], no wrap) as a polyline: the
 * point at `from`, every loop vertex strictly between, and the point at `to`. Curves come out as their chords.
 */
export function traceLoopInterval(s: LidarSurface, k: number, from: number, to: number): TracedPoint[] {
    const segs = s.collision.segments;
    const n0 = { x: 0, y: 0 };
    const n1 = { x: 0, y: 0 };
    const out: TracedPoint[] = [];
    const pointOn = (e: number, param: number): TracedPoint => {
        const { a, b } = segs[e];
        const len = s.edgeLength[e];
        const f = len > 0 ? Math.min(1, Math.max(0, (param - s.edgeParam[e]) / len)) : 0;
        openNormal(s, e, n0);
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, nx: n0.x, ny: n0.y };
    };

    let e = edgeAtParam(s, k, from);
    out.push(pointOn(e, from));
    const last = s.loopStart[k + 1] - 1;
    while (e < last && s.edgeParam[e + 1] < to) {
        // Vertex shared by e and e + 1: average the two normals so the offset stroke bends with the wall
        openNormal(s, e, n0);
        openNormal(s, e + 1, n1);
        let nx = n0.x + n1.x, ny = n0.y + n1.y;
        const nl = Math.hypot(nx, ny);
        if (nl > 1e-9) { nx /= nl; ny /= nl; } else { nx = n1.x; ny = n1.y; }
        const v = segs[e + 1].a;
        out.push({ x: v.x, y: v.y, nx, ny });
        e++;
    }
    out.push(pointOn(e, to));
    return out;
}
