import { describe, expect, it } from 'vitest';
import { CollisionUtils } from '../utils/CollisionUtils';
import type { Segment } from '../utils/types';
import { findClosestIntersection, getRaySegmentIntersection, isPointInPolygon } from './rayReference';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } }) as Segment;
const ray = (x: number, y: number, dx: number, dy: number) => ({ start: { x, y }, direction: { x: dx, y: dy } });

describe('getRaySegmentIntersection', () => {
    it('hits a segment head-on', () => {
        const hit = getRaySegmentIntersection(ray(0, 0, 1, 0), seg(5, -2, 5, 2));
        expect(hit?.distance).toBeCloseTo(5);
        expect(hit?.point.x).toBeCloseTo(5);
        expect(hit?.point.y).toBeCloseTo(0);
    });
    it('hits at a diagonal', () => {
        const d = Math.SQRT1_2;
        const hit = getRaySegmentIntersection(ray(0, 0, d, d), seg(0, 4, 8, 4));
        expect(hit?.point.x).toBeCloseTo(4);
        expect(hit?.distance).toBeCloseTo(4 * Math.SQRT2);
    });
    it('hits exactly on a segment endpoint', () => {
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(5, 0, 5, 3))?.distance).toBeCloseTo(5);
    });
    it('misses beside the segment', () => {
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(5, 1, 5, 3))).toBeNull();
    });
    it('misses a segment behind the ray', () => {
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(-5, -2, -5, 2))).toBeNull();
    });
    it('respects maxDistance', () => {
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(5, -2, 5, 2), 4.9)).toBeNull();
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(5, -2, 5, 2), 5.1)).not.toBeNull();
    });
    it('ignores parallel and collinear segments', () => {
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(2, 1, 8, 1))).toBeNull();
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(2, 0, 8, 0))).toBeNull();
    });
    it('ignores zero-length segments and zero-direction rays', () => {
        expect(getRaySegmentIntersection(ray(0, 0, 1, 0), seg(5, 0, 5, 0))).toBeNull();
        expect(getRaySegmentIntersection(ray(0, 0, 0, 0), seg(5, -1, 5, 1))).toBeNull();
    });
});

describe('findClosestIntersection', () => {
    const walls = [seg(9, -1, 9, 1), seg(3, -1, 3, 1), seg(6, -1, 6, 1)];
    it('selects the nearest hit regardless of segment order', () => {
        expect(findClosestIntersection(ray(0, 0, 1, 0), walls, 100).distance).toBeCloseTo(3);
    });
    it('falls back to the max-distance endpoint when nothing is hit', () => {
        const hit = findClosestIntersection(ray(1, 1, 0, 1), walls, 7);
        expect(hit.distance).toBe(7);
        expect(hit.point).toEqual({ x: 1, y: 8 });
    });
    it('handles an empty segment list', () => {
        expect(findClosestIntersection(ray(0, 0, 1, 0), [], 2).point).toEqual({ x: 2, y: 0 });
    });
});

describe('isPointInPolygon', () => {
    const square = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }];
    const concaveL = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 4 }, { x: 0, y: 4 }];
    it('convex inside/outside', () => {
        expect(isPointInPolygon({ x: 2, y: 2 }, square)).toBe(true);
        expect(isPointInPolygon({ x: 5, y: 2 }, square)).toBe(false);
        expect(isPointInPolygon({ x: 2, y: -1 }, square)).toBe(false);
    });
    it('concave notch is outside', () => {
        expect(isPointInPolygon({ x: 1, y: 3 }, concaveL)).toBe(true);
        expect(isPointInPolygon({ x: 3, y: 3 }, concaveL)).toBe(false);
    });
    it('rejects degenerate polygons', () => {
        expect(isPointInPolygon({ x: 0, y: 0 }, [])).toBe(false);
        expect(isPointInPolygon({ x: 0, y: 0 }, [{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe(false);
    });
});

describe('raySegmentT parity', () => {
    it('agrees with the object wrapper on random rays and segments', () => {
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < 500; i++) {
            const ang = rnd() * Math.PI * 2;
            const r = ray(rnd() * 10, rnd() * 10, Math.cos(ang), Math.sin(ang));
            const s = seg(rnd() * 10, rnd() * 10, rnd() * 10, rnd() * 10);
            const t = CollisionUtils.raySegmentT(r.start.x, r.start.y, r.direction.x, r.direction.y, s.a.x, s.a.y, s.b.x, s.b.y, 20);
            const hit = getRaySegmentIntersection(r, s, 20);
            expect(hit ? hit.distance : -1).toBe(t);
        }
    });
});
