// Pure geometry (no PIXI): turns closed contour loops into wall polygons with holes.
//
// Loops come from buildCaveContours: wall is on the right of travel and out-of-bounds counts as wall.
// So a loop at even nesting depth (0, 2, ...) encloses FLOOR (a hole in the rock) and one at odd depth
// encloses an ISLAND of rock. Wall regions are: the padded map rect minus every depth-0 loop, plus each
// odd-depth loop minus its direct children (floor pockets inside the island).

import type { Pt } from '../utils/CaveContourUtils';

export interface WallRegion {
    outer: Pt[];
    holes: Pt[][];
}

export interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

function area(poly: Pt[]): number {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        s += p.x * q.y - q.x * p.y;
    }
    return Math.abs(s / 2);
}

function contains(poly: Pt[], x: number, y: number): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
}

export function buildWallRegions(rings: Pt[][], bounds: Bounds, margin: number): WallRegion[] {
    const valid = rings.filter(r => r.length >= 3);
    const order = valid.map((ring, i) => ({ ring, i, area: area(ring) })).sort((a, b) => b.area - a.area);

    // Parent = smallest-area (latest in `order`) earlier loop that contains a probe point of this one.
    const parent: number[] = new Array(order.length).fill(-1);
    const depth: number[] = new Array(order.length).fill(0);
    for (let k = 0; k < order.length; k++) {
        const r = order[k].ring;
        // Probe: midpoint of the first edge (not a shared vertex, so touching loops can't confuse it)
        const px = (r[0].x + r[1].x) / 2, py = (r[0].y + r[1].y) / 2;
        for (let j = k - 1; j >= 0; j--) {
            if (contains(order[j].ring, px, py)) { parent[k] = j; depth[k] = depth[j] + 1; break; }
        }
    }

    const rect: Pt[] = [
        { x: bounds.minX - margin, y: bounds.minY - margin },
        { x: bounds.maxX + margin, y: bounds.minY - margin },
        { x: bounds.maxX + margin, y: bounds.maxY + margin },
        { x: bounds.minX - margin, y: bounds.maxY + margin },
    ];
    const root: WallRegion = { outer: rect, holes: [] };
    const regions = new Map<number, WallRegion>();
    const out: WallRegion[] = [root];

    for (let k = 0; k < order.length; k++) {
        if (depth[k] % 2 === 1) {
            const region: WallRegion = { outer: order[k].ring, holes: [] };
            regions.set(k, region);
            out.push(region);
        }
    }
    for (let k = 0; k < order.length; k++) {
        if (depth[k] % 2 === 0) (parent[k] < 0 ? root : regions.get(parent[k])!).holes.push(order[k].ring);
    }
    return out;
}

/** Shoelace area of a region (outer minus holes). Handy for tests. */
export function regionArea(r: WallRegion): number {
    return area(r.outer) - r.holes.reduce((s, h) => s + area(h), 0);
}
