import { describe, expect, it } from 'vitest';
import { buildExactLightPolygon, buildLightPolygon, getRayDirections, lightFanIndices, lightPolygonCapacity, MAX_CORNER_RAYS, writeLightFanPositions } from './LightPolygon';
import { findClosestIntersection } from '../testing/rayReference';
import type { Segment } from './types';
import { segmentJoins } from './SpatialGrid';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
const box = (x0: number, y0: number, x1: number, y1: number) => [
    seg(x0, y0, x1, y0), seg(x1, y0, x1, y1), seg(x1, y1, x0, y1), seg(x0, y1, x0, y0),
];

type P = { x: number; y: number };
/** Runs the buffer-based builder and returns the fan as [{x, y}] for readable assertions. */
function fan(origin: P, segs: Segment[], numRays: number, radius: number): P[] {
    const out = new Float32Array(numRays * 2);
    const n = buildLightPolygon(origin.x, origin.y, segs, segs.length, numRays, radius, out);
    return Array.from({ length: n }, (_, i) => ({ x: out[i * 2], y: out[i * 2 + 1] }));
}
const dist = (p: P, o: P) => Math.hypot(p.x - o.x, p.y - o.y);

describe('buildLightPolygon', () => {
    const origin = { x: 5, y: 5 };

    it('writes one vertex per ray in ascending angle order (radial fan)', () => {
        const poly = fan(origin, box(0, 0, 10, 10), 8, 100);
        expect(poly).toHaveLength(8);
        poly.forEach((p, i) => {
            const expected = (i / 8) * Math.PI * 2;
            const angle = (Math.atan2(p.y - origin.y, p.x - origin.x) + Math.PI * 2) % (Math.PI * 2);
            expect(angle).toBeCloseTo(expected, 4);
        });
    });

    it('empty centred box: axis rays hit the walls 5m away, diagonals at 5*sqrt2', () => {
        const poly = fan(origin, box(0, 0, 10, 10), 8, 100);
        poly.forEach((p, i) => {
            expect(dist(p, origin)).toBeCloseTo(i % 2 === 0 ? 5 : 5 * Math.SQRT2, 4);
        });
        expect(poly[0].x).toBeCloseTo(10, 4);
        expect(poly[2].y).toBeCloseTo(10, 4);
        expect(poly[4].x).toBeCloseTo(0, 4);
        expect(poly[6].y).toBeCloseTo(0, 4);
    });

    it('caps at lightRadius when walls are farther away', () => {
        for (const p of fan(origin, box(-100, -100, 100, 100), 16, 3)) expect(dist(p, origin)).toBeCloseTo(3, 4);
    });

    it('with no segments every point sits on the radius circle', () => {
        const poly = fan(origin, [], 4, 2);
        expect(poly[0].x).toBeCloseTo(7, 4);
        expect(poly[0].y).toBeCloseTo(5, 4);
        expect(poly[1].y).toBeCloseTo(7, 4);
    });

    it('an interior occluder shortens only the shadowed ray', () => {
        const poly = fan(origin, [...box(0, 0, 10, 10), seg(7, 4, 7, 6)], 4, 100);
        expect(dist(poly[0], origin)).toBeCloseTo(2, 4); // east: blocked at x=7
        expect(dist(poly[1], origin)).toBeCloseTo(5, 4);
        expect(dist(poly[2], origin)).toBeCloseTo(5, 4);
        expect(dist(poly[3], origin)).toBeCloseTo(5, 4);
    });

    it('only tests the first segCount segments of the scratch array', () => {
        const segs = [seg(7, 4, 7, 6), seg(2, 4, 2, 6)];
        const out = new Float32Array(8);
        buildLightPolygon(5, 5, segs, 1, 4, 10, out);
        expect(out[0]).toBeCloseTo(7, 4);   // east blocked by segs[0]
        expect(out[4]).toBeCloseTo(-5, 4);  // west ignores segs[1]
    });

    it('overwrites the caller buffer in place and writes nothing past numRays * 2', () => {
        const out = new Float32Array(10).fill(-999);
        const n = buildLightPolygon(5, 5, [], 0, 4, 2, out);
        expect(n).toBe(4);
        expect(out[8]).toBe(-999);
        expect(out[9]).toBe(-999);
        const first = Array.from(out.slice(0, 8));
        buildLightPolygon(5, 5, [], 0, 4, 2, out);
        expect(Array.from(out.slice(0, 8))).toEqual(first);
    });

    it('shares one direction table per numRays', () => {
        expect(getRayDirections(12)).toBe(getRayDirections(12));
    });

    it('matches per-ray findClosestIntersection on a cluttered scene', () => {
        const segs = [...box(0, 0, 20, 20), seg(5, 5, 9, 7), seg(12, 3, 12, 15), seg(3, 12, 14, 18), seg(8, 8, 8, 8)];
        const o = { x: 10, y: 10 };
        const numRays = 90;
        const poly = fan(o, segs, numRays, 8);
        const dirs = getRayDirections(numRays);
        for (let i = 0; i < numRays; i++) {
            const ray = { start: o, direction: { x: dirs[i * 2], y: dirs[i * 2 + 1] } };
            const hit = findClosestIntersection(ray, segs, 8).point;
            expect(poly[i].x).toBeCloseTo(hit.x, 4);
            expect(poly[i].y).toBeCloseTo(hit.y, 4);
        }
    });
});

describe('light mask fan (#93)', () => {
    it('lightFanIndices: one (centre, ray i, ray i + 1) triangle per ray, the last one closing back to ray 0', () => {
        expect([...lightFanIndices(4)]).toEqual([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
    });

    it('lightFanIndices: every ray vertex is used by exactly two triangles', () => {
        const n = 360;
        const uses = new Array(n + 1).fill(0);
        for (const i of lightFanIndices(n)) uses[i]++;
        expect(uses[0]).toBe(n);
        expect(uses.slice(1).every(u => u === 2)).toBe(true);
    });

    it('writeLightFanPositions: centre at 0,0, then each vertex in pixels relative to the light', () => {
        const out = new Float32Array(4 * 2).fill(99);
        writeLightFanPositions([11, 20, 10, 21, 9, 20], 3, 10, 20, 16, out);
        expect([...out]).toEqual([0, 0, 16, 0, 0, 16, -16, 0]);
    });

    it('writeLightFanPositions: with no polygon every vertex collapses onto the centre (covers nothing)', () => {
        const out = new Float32Array(4 * 2).fill(99);
        writeLightFanPositions([], 0, 10, 20, 16, out);
        expect([...out].every(v => v === 0)).toBe(true);
    });

    it('a real light polygon is star-shaped around its origin, so the fan covers it with no overlap', () => {
        // Clutter around the light: the fan's triangles must all wind the same way (no fold-over)
        const segs: Segment[] = [
            { a: { x: 2, y: -3 }, b: { x: 2, y: 3 } },
            { a: { x: -4, y: 1 }, b: { x: -1, y: 4 } },
            { a: { x: -3, y: -2 }, b: { x: 1, y: -2.5 } },
        ];
        const numRays = 90;
        const poly = new Float32Array(numRays * 2);
        const count = buildLightPolygon(0.25, 0.5, segs, segs.length, numRays, 6, poly);
        const pos = new Float32Array((numRays + 1) * 2);
        writeLightFanPositions(poly, count, 0.25, 0.5, 16, pos);
        const idx = lightFanIndices(numRays);
        for (let t = 0; t < idx.length; t += 3) {
            const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
            const cross = (pos[b * 2] - pos[a * 2]) * (pos[c * 2 + 1] - pos[a * 2 + 1])
                - (pos[b * 2 + 1] - pos[a * 2 + 1]) * (pos[c * 2] - pos[a * 2]);
            expect(cross).toBeGreaterThan(0);
        }
    });
});

describe('buildExactLightPolygon (shadow edges at corners)', () => {
    const origin = { x: 5, y: 5 };
    // A pillar between the light and the far wall: its corners cast the shadow edges
    const walls = [...box(0, 0, 20, 10), ...box(8, 6, 9, 7)];

    function exactFan(o: P, segs: Segment[], numRays: number, radius: number, joined = true): P[] {
        const out = new Float32Array(lightPolygonCapacity(numRays) * 2);
        const n = buildExactLightPolygon(o.x, o.y, segs, segs.length, numRays, radius, out, new Float64Array(MAX_CORNER_RAYS), joined ? segmentJoins(segs) : undefined);
        return Array.from({ length: n }, (_, i) => ({ x: out[i * 2], y: out[i * 2 + 1] }));
    }
    const angleOf = (p: P, o: P) => (Math.atan2(p.y - o.y, p.x - o.x) + Math.PI * 2) % (Math.PI * 2);

    it('keeps the fan in ascending angle order, fixed rays included', () => {
        const poly = exactFan(origin, walls, 36, 30);
        expect(poly.length).toBeGreaterThan(36);
        for (let i = 1; i < poly.length; i++) expect(angleOf(poly[i], origin)).toBeGreaterThanOrEqual(angleOf(poly[i - 1], origin));
    });

    it('puts a vertex on each silhouette corner and one on the far wall just past it', () => {
        const poly = exactFan(origin, walls, 36, 30);
        // The pillar's silhouette corners seen from (5, 5): (9, 6) and (8, 7)
        for (const corner of [{ x: 9, y: 6 }, { x: 8, y: 7 }]) {
            expect(poly.some(p => dist(p, corner) < 5e-3)).toBe(true); // a grazing face: the stopping ray lands ε·d/sin² off
            // The grazing ray beside it carries on to the outer wall on the lit side
            const a = angleOf(corner, origin);
            const past = poly.filter(p => Math.abs(angleOf(p, origin) - a) < 1e-3 && dist(p, origin) > dist(corner, origin) + 1);
            expect(past.length).toBeGreaterThanOrEqual(1);
        }
    });

    it('moves its shadow edge smoothly where fixed rays step', () => {
        // Slide the light a little: the exact edge vertex tracks the corner; the fixed-ray fan has none there
        for (const dy of [0, 0.01, 0.02]) {
            const o = { x: 5, y: 5 + dy };
            expect(exactFan(o, walls, 36, 30).some(p => dist(p, { x: 9, y: 6 }) < 5e-3)).toBe(true);
            expect(fan(o, walls, 36, 30).some(p => dist(p, { x: 9, y: 6 }) < 5e-3)).toBe(false);
        }
    });

    it('with the contour joins, casts corner rays only at silhouette corners', () => {
        // Inside the room no box corner bounds a shadow; the pillar has two silhouette corners: 2 rays each
        expect(exactFan(origin, walls, 36, 30)).toHaveLength(36 + 4);
        // Without the joins every corner in reach gets its two rays (still correct, only more rays)
        expect(exactFan(origin, walls, 36, 30, false)).toHaveLength(36 + 2 * 16);
    });

    it('casts nothing extra for corners beyond the radius, and caps the corner rays', () => {
        expect(exactFan(origin, walls, 36, 2)).toHaveLength(36);
        const many: Segment[] = Array.from({ length: 400 }, (_, i) => seg(5 + Math.cos(i) * 3, 5 + Math.sin(i) * 3, 5 + Math.cos(i) * 3.01, 5 + Math.sin(i) * 3.01));
        expect(exactFan(origin, many, 36, 30).length).toBeLessThanOrEqual(lightPolygonCapacity(36));
    });

    it('pads unused mask slots with the first vertex, so the fan still closes', () => {
        const out = new Float32Array((5 + 1) * 2);
        writeLightFanPositions([1, 0, 0, 1, -1, 0], 3, 0, 0, 10, out);
        expect(Array.from(out)).toEqual([0, 0, 10, 0, 0, 10, -10, 0, 10, 0, 10, 0]);
    });
});
