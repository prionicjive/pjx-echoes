import { describe, expect, it } from 'vitest';
import { LightUtils } from './LightUtils';
import type { Segment } from './types';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } }) as Segment;
const box = (x0: number, y0: number, x1: number, y1: number) => [
    seg(x0, y0, x1, y0), seg(x1, y0, x1, y1), seg(x1, y1, x0, y1), seg(x0, y1, x0, y0),
];
const dist = (p: { x: number; y: number }, o: { x: number; y: number }) => Math.hypot(p.x - o.x, p.y - o.y);

describe('buildLightPolygon', () => {
    const origin = { x: 5, y: 5 };

    it('returns one point per ray in ascending angle order', () => {
        const poly = LightUtils.buildLightPolygon(origin, box(0, 0, 10, 10), 8, 100);
        expect(poly).toHaveLength(8);
        expect(poly.map(p => p.angle)).toEqual(poly.map((_, i) => (i / 8) * Math.PI * 2));
    });

    it('empty centred box: axis rays hit the walls 5m away, diagonals at 5*sqrt2', () => {
        const poly = LightUtils.buildLightPolygon(origin, box(0, 0, 10, 10), 8, 100);
        poly.forEach((p, i) => {
            const expected = i % 2 === 0 ? 5 : 5 * Math.SQRT2;
            expect(dist(p.point, origin)).toBeCloseTo(expected, 6);
        });
        expect(poly[0].point.x).toBeCloseTo(10);
        expect(poly[2].point.y).toBeCloseTo(10);
        expect(poly[4].point.x).toBeCloseTo(0);
        expect(poly[6].point.y).toBeCloseTo(0);
    });

    it('caps at lightRadius when walls are farther away', () => {
        const poly = LightUtils.buildLightPolygon(origin, box(-100, -100, 100, 100), 16, 3);
        for (const p of poly) expect(dist(p.point, origin)).toBeCloseTo(3, 6);
    });

    it('with no segments every point sits on the radius circle', () => {
        const poly = LightUtils.buildLightPolygon(origin, [], 4, 2);
        expect(poly[0].point).toEqual({ x: 7, y: 5 });
        expect(poly[1].point.y).toBeCloseTo(7);
    });

    it('an interior occluder shortens only the shadowed ray', () => {
        // Wall at x=7 spanning y 4..6 sits between the origin and the east wall (x=10).
        const poly = LightUtils.buildLightPolygon(origin, [...box(0, 0, 10, 10), seg(7, 4, 7, 6)], 4, 100);
        expect(dist(poly[0].point, origin)).toBeCloseTo(2, 6); // east: blocked at x=7
        expect(dist(poly[1].point, origin)).toBeCloseTo(5, 6); // south: unaffected
        expect(dist(poly[2].point, origin)).toBeCloseTo(5, 6); // west
        expect(dist(poly[3].point, origin)).toBeCloseTo(5, 6); // north
    });
});
