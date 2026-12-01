// Pure geometry (no PIXI / Planck / DOM): converts a tile grid (`isSolid` = wall) into smooth, closed wall contours.
//
// Pipeline: directed boundary edges (wall on the RIGHT of travel, y-down coords) -> traced closed loops
// -> collinear vertices dropped -> every remaining turn replaced by a quarter-circle arc -> tessellated.
// Out-of-bounds counts as wall, so every contour closes (including the bottom/right map borders).
// Saddles (two diagonal walls) turn LEFT, which keeps the walls connected and every loop simple.

import type { Point as Pt, Segment } from './types';
import { isSolid, type TileMap } from '../level/TileKind';

/** Where a piece sits: its loop (index into `loops`) and its tessellated edges `edges[edgeStart .. edgeStart + edgeCount)`. */
interface PieceIndex { loop: number; edgeStart: number; edgeCount: number }

type ContourPiece = PieceIndex & (
    | { kind: 'line'; a: Pt; b: Pt }
    | { kind: 'arc'; a: Pt; b: Pt; center: Pt; radius: number; startAngle: number; endAngle: number }
);

export interface ContourLoop {
    pieces: ContourPiece[];
    /** Tessellated ring vertices in travel order (closed implicitly: last edge returns to vertices[0]). Feeds Planck chains. */
    vertices: Pt[];
    /** Shoelace area of the tessellated loop. Sign depends on loop nesting (outer vs. hole), see tests. */
    signedArea: number;
}

export interface ContourOptions {
    /** Tile edge length in output units (meters when 1). */
    tileSize: number;
    /** Corner radius as a fraction of tileSize, clamped to [0, 0.5]. 0 reproduces the blocky outline. */
    cornerRadius: number;
    /** Chords per quarter circle (>= 1). */
    chordsPerQuarter: number;
}

export interface ContourGeometry {
    loops: ContourLoop[];
    /** Tessellated edges of every loop, in loop order (feeds lighting / LIDAR). */
    edges: Segment[];
    /** Every loop's pieces flattened in loop order (same objects as `loops[i].pieces`). */
    pieces: ContourPiece[];
    /** `pieces[edgePiece[e]]` is the piece that edge `e` tessellates (e.g. a `SpatialGrid.raycast` hit index). */
    edgePiece: Int32Array;
    stats: { loopCount: number; lineCount: number; arcCount: number; edgeCount: number };
}

type Dir = readonly [number, number];
const EPS = 1e-9;

const key = (x: number, y: number) => `${x},${y}`;

/** Directed unit edge between lattice vertices, wall on its right. */
interface LatticeEdge { x0: number; y0: number; x1: number; y1: number; used: boolean }

function collectEdges(grid: TileMap): LatticeEdge[] {
    const h = grid.length;
    const w = h > 0 ? grid[0].length : 0;
    const isWall = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || isSolid(grid[y][x]);
    const edges: LatticeEdge[] = [];
    const add = (x0: number, y0: number, x1: number, y1: number) => edges.push({ x0, y0, x1, y1, used: false });

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            if (isSolid(grid[y][x])) continue;
            if (isWall(x, y - 1)) add(x + 1, y, x, y);         // wall above  -> heading W
            if (isWall(x, y + 1)) add(x, y + 1, x + 1, y + 1); // wall below  -> heading E
            if (isWall(x - 1, y)) add(x, y, x, y + 1);         // wall left   -> heading S
            if (isWall(x + 1, y)) add(x + 1, y + 1, x + 1, y); // wall right  -> heading N
        }
    }
    return edges;
}

/** Traces edges into closed vertex rings (lattice coordinates). */
function traceLoops(edges: LatticeEdge[]): Array<Array<[number, number]>> {
    const out = new Map<string, LatticeEdge[]>();
    for (const e of edges) {
        const k = key(e.x0, e.y0);
        const list = out.get(k);
        if (list) list.push(e); else out.set(k, [e]);
    }

    const loops: Array<Array<[number, number]>> = [];
    for (const start of edges) {
        if (start.used) continue;
        const ring: Array<[number, number]> = [];
        let cur = start;
        while (!cur.used) {
            cur.used = true;
            ring.push([cur.x0, cur.y0]);
            const candidates = (out.get(key(cur.x1, cur.y1)) ?? []).filter(e => !e.used);
            if (candidates.length === 0) break;
            if (candidates.length === 1) { cur = candidates[0]; continue; }
            // Saddle: prefer the left turn (keeps diagonal walls connected).
            const dx = cur.x1 - cur.x0, dy = cur.y1 - cur.y0;
            const left: Dir = [dy, -dx];
            cur = candidates.find(e => e.x1 - e.x0 === left[0] && e.y1 - e.y0 === left[1]) ?? candidates[0];
        }
        loops.push(ring);
    }
    return loops;
}

/** Removes vertices where the heading doesn't change, leaving only turns. */
function cornersOnly(ring: Array<[number, number]>): Array<[number, number]> {
    const n = ring.length;
    const result: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) {
        const p = ring[(i + n - 1) % n], c = ring[i], q = ring[(i + 1) % n];
        const cross = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
        if (cross !== 0) result.push(c);
    }
    return result;
}

const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);

function signedArea(points: Pt[]): number {
    let s = 0;
    for (let i = 0; i < points.length; i++) {
        const p = points[i], q = points[(i + 1) % points.length];
        s += p.x * q.y - q.x * p.y;
    }
    return s / 2;
}

/** `loopIndex` / `edgeOffset`: this loop's index in `loops` and its first edge's index in `edges`. */
function buildLoop(
    corners: Array<[number, number]>, opts: ContourOptions, loopIndex: number, edgeOffset: number,
): { loop: ContourLoop; segs: Segment[] } {
    const { tileSize } = opts;
    const r = Math.min(0.5, Math.max(0, opts.cornerRadius)) * tileSize;
    const chords = Math.max(1, Math.floor(opts.chordsPerQuarter));
    const n = corners.length;

    // Per corner: arc entry / exit points (equal to the vertex when r == 0).
    const info = corners.map((c, i) => {
        const p = corners[(i + n - 1) % n], q = corners[(i + 1) % n];
        const d1: Dir = [Math.sign(c[0] - p[0]), Math.sign(c[1] - p[1])];
        const d2: Dir = [Math.sign(q[0] - c[0]), Math.sign(q[1] - c[1])];
        const v = { x: c[0] * tileSize, y: c[1] * tileSize };
        const entry = { x: v.x - d1[0] * r, y: v.y - d1[1] * r };
        const exit = { x: v.x + d2[0] * r, y: v.y + d2[1] * r };
        return { v, d1, d2, entry, exit };
    });

    const pieces: ContourPiece[] = [];
    const segs: Segment[] = [];
    const flat: Pt[] = [];
    const pushSeg = (a: Pt, b: Pt) => { if (dist(a, b) > EPS) { segs.push({ a, b }); flat.push(a); } };
    const index = (): PieceIndex => ({ loop: loopIndex, edgeStart: edgeOffset + segs.length, edgeCount: 0 });

    for (let i = 0; i < n; i++) {
        const cur = info[i], prev = info[(i + n - 1) % n];
        if (dist(prev.exit, cur.entry) > EPS) {
            const line: ContourPiece = { kind: 'line', a: prev.exit, b: cur.entry, ...index() };
            pieces.push(line);
            pushSeg(prev.exit, cur.entry);
            line.edgeCount = edgeOffset + segs.length - line.edgeStart;
        }
        if (r <= EPS) continue;
        const cross = cur.d1[0] * cur.d2[1] - cur.d1[1] * cur.d2[0];
        const center = { x: cur.entry.x + cur.d2[0] * r, y: cur.entry.y + cur.d2[1] * r };
        const startAngle = Math.atan2(-cur.d2[1], -cur.d2[0]);
        const endAngle = startAngle + Math.sign(cross) * Math.PI / 2;
        const arc: ContourPiece = { kind: 'arc', a: cur.entry, b: cur.exit, center, radius: r, startAngle, endAngle, ...index() };
        pieces.push(arc);
        let last = cur.entry;
        for (let k = 1; k <= chords; k++) {
            const next = k === chords
                ? cur.exit
                : (() => {
                    const ang = startAngle + (endAngle - startAngle) * (k / chords);
                    return { x: center.x + Math.cos(ang) * r, y: center.y + Math.sin(ang) * r };
                })();
            pushSeg(last, next);
            last = next;
        }
        arc.edgeCount = edgeOffset + segs.length - arc.edgeStart;
    }
    return { loop: { pieces, vertices: flat, signedArea: signedArea(flat) }, segs };
}

/** Tile grid (`isSolid` tiles are wall) -> smooth closed wall contours. Deterministic and side-effect free. */
export function buildCaveContours(grid: TileMap, opts: ContourOptions): ContourGeometry {
    const loops: ContourLoop[] = [];
    const edges: Segment[] = [];
    const pieces: ContourPiece[] = [];
    let lineCount = 0, arcCount = 0;

    if (grid.length > 0 && grid[0].length > 0) {
        for (const ring of traceLoops(collectEdges(grid))) {
            const corners = cornersOnly(ring);
            if (corners.length < 4) continue;
            const { loop, segs } = buildLoop(corners, opts, loops.length, edges.length);
            loops.push(loop);
            for (const s of segs) edges.push(s);
            for (const p of loop.pieces) {
                pieces.push(p);
                if (p.kind === 'line') lineCount++; else arcCount++;
            }
        }
    }

    const edgePiece = new Int32Array(edges.length);
    pieces.forEach((p, k) => edgePiece.fill(k, p.edgeStart, p.edgeStart + p.edgeCount));
    return { loops, edges, pieces, edgePiece, stats: { loopCount: loops.length, lineCount, arcCount, edgeCount: edges.length } };
}
