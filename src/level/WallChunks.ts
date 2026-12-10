// Pure geometry (no PIXI): splits the wall fill's triangles into a grid of chunks the camera can cull (PERF-5, #151).
//
// Each triangle is clipped by the grid lines it crosses (a triangle is convex, so clipping it to a cell is exact and
// gives a convex polygon, fanned back into triangles). Grid lines exist only inside the map: the outer row and column
// of cells are open-ended, so the huge triangles of the padded margin land in a few border chunks instead of
// hundreds of empty cells. Chunks keep their own vertices (no sharing), in the triangles' own units.

export interface WallChunkGrid {
    /** Top-left of the map in the triangles' units. */
    originX: number;
    originY: number;
    /** Cell edge length. */
    size: number;
    /** Cells across / down inside the map; one open-ended cell is added on every side. */
    cols: number;
    rows: number;
}

export interface WallChunk {
    /** [x0, y0, x1, y1, ...] */
    positions: Float32Array;
    indices: Uint32Array;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/** Grid for a map of `width` x `height` at `origin`, with cells of about `size` (the last row / column absorbs the rest). */
export function wallChunkGrid(originX: number, originY: number, width: number, height: number, size: number): WallChunkGrid {
    return {
        originX,
        originY,
        size,
        cols: Math.max(1, Math.floor(width / size)),
        rows: Math.max(1, Math.floor(height / size)),
    };
}

/** Cell index of `v` along one axis: -1 before the map, `cells` past it (open-ended), else floor((v - origin) / size). */
function cellOf(v: number, origin: number, size: number, cells: number): number {
    const i = Math.floor((v - origin) / size);
    return i < -1 ? -1 : i > cells ? cells : i;
}

/** Lower grid line of cell `i` (-Infinity for the open cell before the map). */
function lineBefore(i: number, origin: number, size: number): number {
    return i < 0 ? -Infinity : origin + i * size;
}

/** Upper grid line of cell `i` (+Infinity for the open cell past the map; the last inner cell runs to it). */
function lineAfter(i: number, origin: number, size: number, cells: number): number {
    return i >= cells ? Infinity : i === cells - 1 ? Infinity : origin + (i + 1) * size;
}

interface Bucket {
    pos: number[];
    idx: number[];
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/**
 * Clips a convex polygon (flat [x, y, ...]) to `axis` (0 = x, 1 = y) >= `lo` and <= `hi`. Crossings are computed
 * from the edge's endpoints in a fixed order, so both cells on a grid line get the same point (no cracks).
 */
function clipAxis(poly: number[], axis: 0 | 1, lo: number, hi: number): number[] {
    let out = poly;
    if (lo !== -Infinity) out = clipHalf(out, axis, lo, 1);
    if (hi !== Infinity && out.length >= 6) out = clipHalf(out, axis, hi, -1);
    return out;
}

/** Keeps the side where sign * (v - line) >= 0. */
function clipHalf(poly: number[], axis: 0 | 1, line: number, sign: 1 | -1): number[] {
    const out: number[] = [];
    const n = poly.length / 2;
    for (let i = 0; i < n; i++) {
        const ax = poly[i * 2], ay = poly[i * 2 + 1];
        const j = (i + 1) % n;
        const bx = poly[j * 2], by = poly[j * 2 + 1];
        const av = axis === 0 ? ax : ay;
        const bv = axis === 0 ? bx : by;
        const aIn = sign * (av - line) >= 0;
        const bIn = sign * (bv - line) >= 0;
        if (aIn) out.push(ax, ay);
        if (aIn !== bIn) {
            // Same endpoint order whichever side we are on
            const swap = av > bv;
            const px = swap ? bx : ax, py = swap ? by : ay, pv = swap ? bv : av;
            const qx = swap ? ax : bx, qy = swap ? ay : by, qv = swap ? av : bv;
            const t = (line - pv) / (qv - pv);
            if (axis === 0) out.push(line, py + (qy - py) * t);
            else out.push(px + (qx - px) * t, line);
        }
    }
    return out;
}

function addPolygon(b: Bucket, poly: number[]): void {
    const base = b.pos.length / 2;
    const n = poly.length / 2;
    for (let i = 0; i < n; i++) {
        const x = poly[i * 2], y = poly[i * 2 + 1];
        b.pos.push(x, y);
        if (x < b.minX) b.minX = x;
        if (x > b.maxX) b.maxX = x;
        if (y < b.minY) b.minY = y;
        if (y > b.maxY) b.maxY = y;
    }
    for (let i = 1; i < n - 1; i++) b.idx.push(base, base + i, base + i + 1);
}

/**
 * Splits indexed triangles into grid chunks. Every triangle's area ends up in exactly the chunks of the cells it
 * covers; empty cells give no chunk. Degenerate pieces (fewer than 3 vertices after clipping) are dropped.
 */
export function chunkWallTriangles(vertices: ArrayLike<number>, indices: ArrayLike<number>, grid: WallChunkGrid): WallChunk[] {
    const { originX, originY, size, cols, rows } = grid;
    const across = cols + 2;
    const buckets = new Map<number, Bucket>();
    const bucket = (cx: number, cy: number): Bucket => {
        const key = (cy + 1) * across + (cx + 1);
        let b = buckets.get(key);
        if (!b) {
            b = { pos: [], idx: [], minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
            buckets.set(key, b);
        }
        return b;
    };

    for (let t = 0; t + 2 < indices.length; t += 3) {
        const a = indices[t] * 2, b = indices[t + 1] * 2, c = indices[t + 2] * 2;
        const tri = [vertices[a], vertices[a + 1], vertices[b], vertices[b + 1], vertices[c], vertices[c + 1]];
        const x0 = cellOf(Math.min(tri[0], tri[2], tri[4]), originX, size, cols);
        const x1 = cellOf(Math.max(tri[0], tri[2], tri[4]), originX, size, cols);
        const y0 = cellOf(Math.min(tri[1], tri[3], tri[5]), originY, size, rows);
        const y1 = cellOf(Math.max(tri[1], tri[3], tri[5]), originY, size, rows);
        // The last inner cell runs to infinity (lineAfter), so fold the open cell past the map into it
        const cx0 = Math.min(x0, cols - 1), cx1 = Math.min(x1, cols - 1);
        const cy0 = Math.min(y0, rows - 1), cy1 = Math.min(y1, rows - 1);
        if (cx0 === cx1 && cy0 === cy1) {
            addPolygon(bucket(cx0, cy0), tri);
            continue;
        }
        for (let cx = cx0; cx <= cx1; cx++) {
            const byX = clipAxis(tri, 0, lineBefore(cx, originX, size), lineAfter(cx, originX, size, cols));
            if (byX.length < 6) continue;
            for (let cy = cy0; cy <= cy1; cy++) {
                const piece = clipAxis(byX, 1, lineBefore(cy, originY, size), lineAfter(cy, originY, size, rows));
                if (piece.length >= 6) addPolygon(bucket(cx, cy), piece);
            }
        }
    }

    const chunks: WallChunk[] = [];
    for (const key of [...buckets.keys()].sort((p, q) => p - q)) {
        const b = buckets.get(key)!;
        if (b.idx.length === 0) continue;
        chunks.push({
            positions: new Float32Array(b.pos),
            indices: new Uint32Array(b.idx),
            minX: b.minX,
            minY: b.minY,
            maxX: b.maxX,
            maxY: b.maxY,
        });
    }
    return chunks;
}

/** True if the chunk's box overlaps the view rectangle grown by `margin` on every side. */
export function chunkInView(
    chunk: Pick<WallChunk, 'minX' | 'minY' | 'maxX' | 'maxY'>,
    viewX: number, viewY: number, viewWidth: number, viewHeight: number, margin: number
): boolean {
    return chunk.maxX >= viewX - margin && chunk.minX <= viewX + viewWidth + margin
        && chunk.maxY >= viewY - margin && chunk.minY <= viewY + viewHeight + margin;
}
