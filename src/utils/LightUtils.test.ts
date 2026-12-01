import { describe, expect, it } from 'vitest';
import { LightUtils } from './LightUtils';
import { findClosestIntersection } from '../testing/rayReference';
import type { Segment } from './types';
import type { Light } from '../light/Light';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } }) as Segment;
const box = (x0: number, y0: number, x1: number, y1: number) => [
    seg(x0, y0, x1, y0), seg(x1, y0, x1, y1), seg(x1, y1, x0, y1), seg(x0, y1, x0, y0),
];

type P = { x: number; y: number };
/** Runs the buffer-based builder and returns the fan as [{x, y}] for readable assertions. */
function fan(origin: P, segs: Segment[], numRays: number, radius: number): P[] {
    const out = new Float32Array(numRays * 2);
    const n = LightUtils.buildLightPolygon(origin.x, origin.y, segs, segs.length, numRays, radius, out);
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
        LightUtils.buildLightPolygon(5, 5, segs, 1, 4, 10, out);
        expect(out[0]).toBeCloseTo(7, 4);   // east blocked by segs[0]
        expect(out[4]).toBeCloseTo(-5, 4);  // west ignores segs[1]
    });

    it('overwrites the caller buffer in place and writes nothing past numRays * 2', () => {
        const out = new Float32Array(10).fill(-999);
        const n = LightUtils.buildLightPolygon(5, 5, [], 0, 4, 2, out);
        expect(n).toBe(4);
        expect(out[8]).toBe(-999);
        expect(out[9]).toBe(-999);
        const first = Array.from(out.slice(0, 8));
        LightUtils.buildLightPolygon(5, 5, [], 0, 4, 2, out);
        expect(Array.from(out.slice(0, 8))).toEqual(first);
    });

    it('shares one direction table per numRays', () => {
        expect(LightUtils.getRayDirections(12)).toBe(LightUtils.getRayDirections(12));
    });

    it('matches per-ray findClosestIntersection on a cluttered scene', () => {
        const segs = [...box(0, 0, 20, 20), seg(5, 5, 9, 7), seg(12, 3, 12, 15), seg(3, 12, 14, 18), seg(8, 8, 8, 8)];
        const o = { x: 10, y: 10 };
        const numRays = 90;
        const poly = fan(o, segs, numRays, 8);
        const dirs = LightUtils.getRayDirections(numRays);
        for (let i = 0; i < numRays; i++) {
            const ray = { start: o, direction: { x: dirs[i * 2], y: dirs[i * 2 + 1] } };
            const hit = findClosestIntersection(ray, segs, 8).point;
            expect(poly[i].x).toBeCloseTo(hit.x, 4);
            expect(poly[i].y).toBeCloseTo(hit.y, 4);
        }
    });
});

describe('isLightOnScreen (world-space culling)', () => {
    const ppm = 16; // Config.PixelsPerMeter
    // Visible area in WORLD pixels: camera offset (1600, 1600) plus a 400x300 viewport at zoom 1
    const bounds = [1600, 1600, 2000, 1900] as const;
    /** A fading light far from the origin: Light.update() is skipped while fading, so its sprite still holds the
     *  SCREEN pixels renderLight wrote last frame (here (200, 150)), not world pixels. */
    const fadingLight = (worldX: number, worldY: number) => ({
        sprite: { x: 200, y: 150 },
        radius: 2,
        getPosition: () => ({ x: worldX, y: worldY }),
    }) as unknown as Light;

    it('tests the world position, not stale screen-space sprite coordinates', () => {
        // World (112.5, 109.375) m = (1800, 1750) px: the middle of the view
        expect(LightUtils.isLightOnScreen(fadingLight(1800 / ppm, 1750 / ppm), ...bounds)).toBe(true);
    });

    it('still culls a light whose world position is out of view', () => {
        // Sprite (200, 150) would be "on screen" for bounds starting at 0, but the light is near the origin here
        expect(LightUtils.isLightOnScreen(fadingLight(200 / ppm, 150 / ppm), ...bounds)).toBe(false);
    });

    it('keeps the radius margin: a light just outside the edge but reaching in is drawn', () => {
        expect(LightUtils.isLightOnScreen(fadingLight((2000 + 20) / ppm, 1750 / ppm), ...bounds)).toBe(true);  // 20 px out, r = 32 px
        expect(LightUtils.isLightOnScreen(fadingLight((2000 + 40) / ppm, 1750 / ppm), ...bounds)).toBe(false); // 40 px out
    });
});
