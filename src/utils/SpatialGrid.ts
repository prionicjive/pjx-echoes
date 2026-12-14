// Pure uniform spatial grid over Segment[] (no PIXI / Planck runtime / DOM). Built once per level;
// each light/LIDAR query only touches the cells overlapping its bounds instead of scanning the whole cave.
import { CollisionUtils } from './CollisionUtils';
import type { Segment } from './types';

export interface QueryBounds { minX: number; maxX: number; minY: number; maxY: number }

/** Closest wall hit of `SpatialGrid.raycast`: distance along the (unit) ray and the index into `segments`. */
export interface GridRayHit { t: number; index: number }

/** Everything a light / LIDAR pulse needs to find nearby walls. `grid` null = brute-force AABB filter. */
export interface LightCollisionData {
    segments: Segment[];
    grid: SpatialGrid | null;
    /**
     * The segment that continues each segment's contour (its `a` is this one's `b`), where there is one: lights use it
     * to cast corner rays only at silhouette corners (`buildExactLightPolygon`). Missing: every corner gets rays.
     */
    next?: ReadonlyMap<Segment, Segment>;
}

/**
 * Margin (meters) for the raycast's cell-boundary stop tests. Walls sit exactly on cell boundaries, and a
 * segment's `t` and a boundary's `t` come from different formulas, so "hit before the boundary" must hold
 * by more than rounding before the walk may stop (otherwise an equal-`t` hit in the next cell could be missed).
 */
const RAY_EPS = 1e-7;

export class SpatialGrid {
    private readonly minX: number;
    private readonly minY: number;
    private readonly cols: number;
    private readonly rows: number;
    private readonly invCell: number;
    /** CSR layout: cell c holds items[offsets[c] .. offsets[c + 1]). */
    private readonly offsets: Int32Array;
    private readonly items: Int32Array;
    /** Segment endpoints packed as [ax, ay, bx, by] per segment (same doubles as `segments`). */
    private readonly coords: Float64Array;
    /** Last query id that returned each segment, for duplicate-free results without a Set. */
    private readonly stamps: Int32Array;
    private queryId = 0;
    /** Index scratch behind `query`. */
    private readonly indexScratch: number[] = [];

    constructor(readonly segments: Segment[], readonly cellSize: number) {
        if (!(cellSize > 0)) throw new Error('SpatialGrid cellSize must be positive');
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const s of segments) {
            minX = Math.min(minX, s.a.x, s.b.x); maxX = Math.max(maxX, s.a.x, s.b.x);
            minY = Math.min(minY, s.a.y, s.b.y); maxY = Math.max(maxY, s.a.y, s.b.y);
        }
        if (segments.length === 0) { minX = minY = 0; maxX = maxY = 0; }

        this.minX = minX;
        this.minY = minY;
        this.invCell = 1 / cellSize;
        this.cols = Math.floor((maxX - minX) * this.invCell) + 1;
        this.rows = Math.floor((maxY - minY) * this.invCell) + 1;
        this.stamps = new Int32Array(segments.length);
        this.coords = new Float64Array(segments.length * 4);
        segments.forEach((s, i) => this.coords.set([s.a.x, s.a.y, s.b.x, s.b.y], i * 4));

        // Two passes (count, fill) into a flat array.
        const counts = new Int32Array(this.cols * this.rows + 1);
        const forCells = (s: Segment, fn: (cell: number) => void) => {
            const c0 = this.col(Math.min(s.a.x, s.b.x)), c1 = this.col(Math.max(s.a.x, s.b.x));
            const r0 = this.row(Math.min(s.a.y, s.b.y)), r1 = this.row(Math.max(s.a.y, s.b.y));
            for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * this.cols + c);
        };
        segments.forEach(s => forCells(s, cell => counts[cell + 1]++));
        for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
        this.offsets = counts;
        this.items = new Int32Array(counts[counts.length - 1]);
        const cursor = counts.slice(0, -1);
        segments.forEach((s, i) => forCells(s, cell => { this.items[cursor[cell]++] = i; }));
    }

    private col(x: number): number {
        return Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.minX) * this.invCell)));
    }
    private row(y: number): number {
        return Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.minY) * this.invCell)));
    }

    /** New dedup id. Int32 stamps: wrap the counter (and reset stamps) before it can overflow and break dedup. */
    private nextQueryId(): number {
        if (++this.queryId >= 0x7fffffff) { this.stamps.fill(0); this.queryId = 1; }
        return this.queryId;
    }

    /**
     * Writes the index of every segment whose AABB overlaps `bounds` (each exactly once, in cell order) into
     * `out` and returns the count: the same set as a linear AABB filter. `out` is caller-owned scratch (it only
     * allocates when it has to grow); only the first `count` entries are meaningful.
     */
    queryIndices(bounds: QueryBounds, out: number[]): number {
        const id = this.nextQueryId();
        const coords = this.coords;
        const c0 = this.col(bounds.minX), c1 = this.col(bounds.maxX);
        const r0 = this.row(bounds.minY), r1 = this.row(bounds.maxY);
        let n = 0;
        for (let r = r0; r <= r1; r++) {
            for (let c = c0; c <= c1; c++) {
                const cell = r * this.cols + c;
                for (let k = this.offsets[cell], end = this.offsets[cell + 1]; k < end; k++) {
                    const idx = this.items[k];
                    if (this.stamps[idx] === id) continue;
                    this.stamps[idx] = id;
                    // Exact AABB test so results match a linear filter (cells alone over-report ~2x)
                    const ax = coords[idx * 4], ay = coords[idx * 4 + 1], bx = coords[idx * 4 + 2], by = coords[idx * 4 + 3];
                    if (Math.max(ax, bx) < bounds.minX || Math.min(ax, bx) > bounds.maxX
                        || Math.max(ay, by) < bounds.minY || Math.min(ay, by) > bounds.maxY) continue;
                    out[n++] = idx;
                }
            }
        }
        return n;
    }

    /**
     * Writes every segment whose AABB overlaps `bounds` (each exactly once) into `out` and returns the count.
     * Returns exactly the segments whose AABB overlaps `bounds` (same set as a linear filter, in cell order).
     * `out` is a caller-owned scratch array; only the first `count` entries are meaningful.
     */
    query(bounds: QueryBounds, out: Segment[]): number {
        const idx = this.indexScratch;
        const n = this.queryIndices(bounds, idx);
        for (let i = 0; i < n; i++) out[i] = this.segments[idx[i]];
        return n;
    }

    /**
     * Closest segment hit by the ray from (ox, oy) along the unit vector (dx, dy), within `maxT` meters.
     * Same hit test as `CollisionUtils.raySegmentT` (so `t` matches a brute-force scan bit for bit); exact
     * ties go to the lowest segment index. Walks grid cells along the ray (DDA, also scanning both side cells
     * where it crosses a cell corner) and stops once the best hit is closer than the next cell boundary by more
     * than `RAY_EPS`. The origin may lie outside the grid.
     *
     * @param out optional result object to fill (allocation-free loops); a fresh one otherwise.
     * @returns the hit, or null (no wall within `maxT`, zero direction, or an empty grid).
     */
    raycast(ox: number, oy: number, dx: number, dy: number, maxT: number, out?: GridRayHit): GridRayHit | null {
        if ((dx === 0 && dy === 0) || !(maxT > 0) || this.segments.length === 0) return null;

        // Clip the ray to the grid's world box (slab test).
        const cell = this.cellSize;
        const x0 = this.minX, y0 = this.minY;
        const x1 = x0 + this.cols * cell, y1 = y0 + this.rows * cell;
        let tEnter = 0, tExit = maxT;
        if (dx === 0) {
            if (ox < x0 || ox > x1) return null;
        } else {
            const ta = (x0 - ox) / dx, tb = (x1 - ox) / dx;
            tEnter = Math.max(tEnter, Math.min(ta, tb));
            tExit = Math.min(tExit, Math.max(ta, tb));
        }
        if (dy === 0) {
            if (oy < y0 || oy > y1) return null;
        } else {
            const ta = (y0 - oy) / dy, tb = (y1 - oy) / dy;
            tEnter = Math.max(tEnter, Math.min(ta, tb));
            tExit = Math.min(tExit, Math.max(ta, tb));
        }
        if (tEnter > tExit) return null;

        let c = this.col(ox + dx * tEnter);
        let r = this.row(oy + dy * tEnter);
        const stepC = dx > 0 ? 1 : -1, stepR = dy > 0 ? 1 : -1;
        // Distance from the origin to the next column / row boundary, recomputed from the origin (no drift).
        const edgeC = dx > 0 ? 1 : 0, edgeR = dy > 0 ? 1 : 0;
        let tMaxX = dx === 0 ? Infinity : (x0 + (c + edgeC) * cell - ox) / dx;
        let tMaxY = dy === 0 ? Infinity : (y0 + (r + edgeR) * cell - oy) / dy;

        const id = this.nextQueryId();
        const coords = this.coords;
        const cols = this.cols, rows = this.rows;
        let bestT = maxT, bestIndex = -1;
        // `cur` is the cell on the ray's path (-1 once it leaves the grid). Where the ray crosses a cell corner,
        // sideA / sideB are the two cells beside the diagonal step: the corner point itself belongs (by floor) to
        // the higher-index cell of the four, which a plain DDA can skip, so both are scanned too.
        let cur = r * cols + c, sideA = -1, sideB = -1;
        for (;;) {
            for (let q = 0; q < 3; q++) {
                const cellIdx = q === 0 ? cur : q === 1 ? sideA : sideB;
                if (cellIdx < 0) continue;
                for (let k = this.offsets[cellIdx], end = this.offsets[cellIdx + 1]; k < end; k++) {
                    const i = this.items[k];
                    if (this.stamps[i] === id) continue;
                    this.stamps[i] = id;
                    // Inlined CollisionUtils.raySegmentT, same operations in the same order (t bit-identical; the
                    // parity tests compare against it). The zero-direction case was rejected above.
                    const o = i * 4;
                    const ax = coords[o], ay = coords[o + 1];
                    const sx = coords[o + 2] - ax, sy = coords[o + 3] - ay;
                    const sMagSq = sx * sx + sy * sy;
                    if (sMagSq === 0) continue;
                    const cross = dx * sy - dy * sx;
                    if (cross * cross < 1e-20 * sMagSq) continue;
                    const t = ((ax - ox) * sy - (ay - oy) * sx) / cross;
                    if (!(t > 0 && t <= bestT)) continue;
                    const u = ((ax - ox) * dy - (ay - oy) * dx) / cross;
                    if (!(u >= 0 && u <= 1)) continue;
                    if (bestIndex < 0 || t < bestT || i < bestIndex) {
                        bestT = t;
                        bestIndex = i;
                    }
                }
            }
            if (cur < 0) break;
            const cellExitT = Math.min(tMaxX, tMaxY);
            if (bestIndex >= 0 && bestT + RAY_EPS < cellExitT) break;
            if (cellExitT > tExit + RAY_EPS) break;

            sideA = sideB = -1;
            if (Math.abs(tMaxX - tMaxY) <= RAY_EPS) {
                const nc = c + stepC, nr = r + stepR;
                const cIn = nc >= 0 && nc < cols, rIn = nr >= 0 && nr < rows;
                if (cIn) { sideA = r * cols + nc; tMaxX = (x0 + (nc + edgeC) * cell - ox) / dx; }
                if (rIn) { sideB = nr * cols + c; tMaxY = (y0 + (nr + edgeR) * cell - oy) / dy; }
                c = nc; r = nr;
                cur = cIn && rIn ? r * cols + c : -1;
            } else if (tMaxX < tMaxY) {
                c += stepC;
                if (c < 0 || c >= cols) break;
                tMaxX = (x0 + (c + edgeC) * cell - ox) / dx;
                cur = r * cols + c;
            } else {
                r += stepR;
                if (r < 0 || r >= rows) break;
                tMaxY = (y0 + (r + edgeR) * cell - oy) / dy;
                cur = r * cols + c;
            }
        }

        if (bestIndex < 0) return null;
        const hit = out ?? { t: 0, index: 0 };
        hit.t = bestT;
        hit.index = bestIndex;
        return hit;
    }
}

/** Fills `out` with nearby segments (grid query when available, else a linear AABB filter). Returns the count. */
export function gatherNearbySegments(data: LightCollisionData, bounds: QueryBounds, out: Segment[]): number {
    if (data.grid) return data.grid.query(bounds, out);
    let n = 0;
    for (const s of data.segments) if (CollisionUtils.isSegmentInBounds(s, bounds)) out[n++] = s;
    return n;
}

/** ~4 m cells: smaller than the Torch/Player light radii, so a query touches only a handful of cells. */
const LIGHT_GRID_CELL_SIZE = 4;

export function createLightCollisionData(segments: Segment[], cellSize = LIGHT_GRID_CELL_SIZE): LightCollisionData {
    return { segments, grid: new SpatialGrid(segments, cellSize), next: segmentJoins(segments) };
}

/** Each segment's continuation: the one segment whose `a` is exactly its `b` (contour loops run head to tail). */
export function segmentJoins(segments: readonly Segment[]): Map<Segment, Segment> {
    const byStart = new Map<string, Segment | null>();
    for (const s of segments) {
        const key = `${s.a.x},${s.a.y}`;
        byStart.set(key, byStart.has(key) ? null : s); // two segments start here: no single continuation
    }
    const next = new Map<Segment, Segment>();
    for (const s of segments) {
        const n = byStart.get(`${s.b.x},${s.b.y}`);
        if (n && n !== s) next.set(s, n);
    }
    return next;
}
