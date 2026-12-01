import { describe, expect, it } from 'vitest';
import { CollisionUtils } from './CollisionUtils';
import type { Segment } from './types';

const seg = (ax: number, ay: number, bx: number, by: number) => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } }) as Segment;

describe('isSegmentInBounds', () => {
    const bounds = { minX: 0, maxX: 10, minY: 0, maxY: 10 };
    it('detects overlap and separation', () => {
        expect(CollisionUtils.isSegmentInBounds(seg(-5, 5, 5, 5), bounds)).toBe(true);
        expect(CollisionUtils.isSegmentInBounds(seg(11, 0, 20, 0), bounds)).toBe(false);
        expect(CollisionUtils.isSegmentInBounds(seg(2, 12, 8, 15), bounds)).toBe(false);
    });
});

describe('raySegmentT', () => {
    it('returns the distance for a hit and -1 for every kind of miss', () => {
        expect(CollisionUtils.raySegmentT(0, 0, 1, 0, 5, -2, 5, 2, Infinity)).toBeCloseTo(5);
        expect(CollisionUtils.raySegmentT(0, 0, 1, 0, 5, -2, 5, 2, 4.9)).toBe(-1);   // beyond maxT
        expect(CollisionUtils.raySegmentT(0, 0, 1, 0, -5, -2, -5, 2, Infinity)).toBe(-1); // behind
        expect(CollisionUtils.raySegmentT(0, 0, 1, 0, 5, 1, 5, 3, Infinity)).toBe(-1);    // off the segment
        expect(CollisionUtils.raySegmentT(0, 0, 1, 0, 2, 1, 8, 1, Infinity)).toBe(-1);    // parallel
        expect(CollisionUtils.raySegmentT(0, 0, 1, 0, 5, 0, 5, 0, Infinity)).toBe(-1);    // degenerate segment
        expect(CollisionUtils.raySegmentT(0, 0, 0, 0, 5, -1, 5, 1, Infinity)).toBe(-1);   // zero direction
    });
});
