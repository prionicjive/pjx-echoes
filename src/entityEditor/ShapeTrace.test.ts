import { describe, expect, it } from 'vitest';
import { isConvex } from '../config/EntityLook';
import { convexHull, simplifyHull, traceSpriteHull } from './ShapeTrace';

describe('convexHull', () => {
    it('drops inner and collinear points', () => {
        const hull = convexHull([[0, 0], [2, 0], [1, 0], [2, 2], [0, 2], [1, 1]]);
        expect(hull).toHaveLength(4);
        expect(isConvex(hull)).toBe(true);
    });
});

describe('simplifyHull', () => {
    it('keeps at most maxPoints and stays convex', () => {
        const circle = Array.from({ length: 32 }, (_, i): [number, number] => [Math.cos(i / 32 * Math.PI * 2), Math.sin(i / 32 * Math.PI * 2)]);
        const out = simplifyHull(convexHull(circle), 8);
        expect(out).toHaveLength(8);
        expect(isConvex(out)).toBe(true);
    });
});

describe('traceSpriteHull', () => {
    it('a solid square frame traces to the sprite box, centered, in meters', () => {
        const alpha = new Uint8Array(4 * 4).fill(255);
        const pts = traceSpriteHull(alpha, 4, 4, { width: 1, height: 1 }, 8);
        expect(pts).toHaveLength(4);
        for (const [x, y] of pts) {
            expect(Math.abs(x)).toBeCloseTo(0.5);
            expect(Math.abs(y)).toBeCloseTo(0.5);
        }
    });

    it('a triangle of pixels gives a convex polygon inside the box', () => {
        const w = 16, h = 16;
        const alpha = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.abs(x - 7.5) <= y / 2) alpha[y * w + x] = 255;
        const pts = traceSpriteHull(alpha, w, h, { width: 2, height: 2 }, 6);
        expect(pts.length).toBeGreaterThanOrEqual(3);
        expect(pts.length).toBeLessThanOrEqual(6);
        expect(isConvex(pts)).toBe(true);
        for (const [x, y] of pts) expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1);
    });

    it('a fully transparent frame traces nothing', () => {
        expect(traceSpriteHull(new Uint8Array(16), 4, 4, { width: 1, height: 1 }, 8)).toEqual([]);
    });
});
