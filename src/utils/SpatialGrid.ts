// Pure uniform spatial grid over Segment[] (no PIXI / Planck runtime / DOM). Built once per level;
// each light/LIDAR query only touches the cells overlapping its bounds instead of scanning the whole cave.
import { CollisionUtils } from './CollisionUtils';
import type { Segment } from './types';

export interface QueryBounds { minX: number; maxX: number; minY: number; maxY: number }

/** Everything a light / LIDAR pulse needs to find nearby walls. `grid` null = brute-force AABB filter. */
export interface LightCollisionData {
    segments: Segment[];
    grid: SpatialGrid | null;
}

export class SpatialGrid {
    private readonly minX: number;
    private readonly minY: number;
    private readonly cols: number;
    private readonly rows: number;
    private readonly invCell: number;
    /** CSR layout: cell c holds items[offsets[c] .. offsets[c + 1]). */
    private readonly offsets: Int32Array;
    private readonly items: Int32Array;
    /** Last query id that returned each segment, for duplicate-free results without a Set. */
    private readonly stamps: Int32Array;
    private queryId = 0;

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

    /**
     * Writes every segment whose cells overlap `bounds` (each exactly once) into `out` and returns the count.
     * Returns exactly the segments whose AABB overlaps `bounds` (same set as a linear filter, in cell order).
     * `out` is a caller-owned scratch array; only the first `count` entries are meaningful.
     */
    query(bounds: QueryBounds, out: Segment[]): number {
        // Int32 stamps: wrap the counter (and reset stamps) before it can overflow and break dedup
        if (++this.queryId >= 0x7fffffff) { this.stamps.fill(0); this.queryId = 1; }
        const id = this.queryId;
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
                    const seg = this.segments[idx];
                    // Exact AABB test so results match a linear filter (cells alone over-report ~2x)
                    if (CollisionUtils.isSegmentInBounds(seg, bounds)) out[n++] = seg;
                }
            }
        }
        return n;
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
export const LIGHT_GRID_CELL_SIZE = 4;

export function createLightCollisionData(segments: Segment[], cellSize = LIGHT_GRID_CELL_SIZE): LightCollisionData {
    return { segments, grid: new SpatialGrid(segments, cellSize) };
}
