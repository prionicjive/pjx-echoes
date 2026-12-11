import { describe, expect, it } from 'vitest';
import { isLightInView, samePolygonPose, viewBoundsFromPixels } from './LightCulling';

const view = { minX: 10, maxX: 30, minY: 10, maxY: 20 };

describe('isLightInView', () => {
    it('lights inside the view are visible', () => {
        expect(isLightInView(20, 15, 1, view)).toBe(true);
    });
    it('a light outside whose radius reaches the edge is visible; just short of it is culled', () => {
        expect(isLightInView(5, 15, 5, view)).toBe(true);   // touches minX
        expect(isLightInView(5, 15, 4.9, view)).toBe(false);
    });
    it('uses true circle-vs-rectangle distance at corners (not a bounding square)', () => {
        // 3,4 off the corner => distance 5
        expect(isLightInView(7, 6, 4.9, view)).toBe(false);
        expect(isLightInView(7, 6, 5.0, view)).toBe(true);
    });
    it('margin extends the reach', () => {
        expect(isLightInView(5, 15, 4, view, 1)).toBe(true);
    });
});

describe('viewBoundsFromPixels', () => {
    const ppm = 16;
    it('converts the visible pixel rectangle to meters', () => {
        expect(viewBoundsFromPixels(160, 320, 480, 640, ppm)).toEqual({ minX: 10, maxX: 30, minY: 20, maxY: 40 });
    });
    it('zoom: the visible span is viewport / scale, so zooming out (0.6x) widens it and in (2x) narrows it', () => {
        const vw = 1280, vh = 720;
        const at = (scale: number) => viewBoundsFromPixels(0, 0, vw / scale, vh / scale, ppm);
        expect(at(0.6).maxX).toBeGreaterThan(at(1).maxX);
        expect(at(2).maxX).toBeLessThan(at(1).maxX);
        // View spans 80m at 1x (1280px / 16), ~133m at 0.6x and 40m at 2x
        expect(isLightInView(100, 10, 1, at(1))).toBe(false);
        expect(isLightInView(100, 10, 1, at(0.6))).toBe(true);
        expect(isLightInView(50, 10, 1, at(2))).toBe(false);
    });
});

describe('samePolygonPose', () => {
    it('reuses only an exact pose match', () => {
        expect(samePolygonPose(1, 2, 3, 1, 2, 3)).toBe(true);
        expect(samePolygonPose(1, 2, 3, 1.0001, 2, 3)).toBe(false);
        expect(samePolygonPose(1, 2, 3, 1, 2.5, 3)).toBe(false);
        expect(samePolygonPose(1, 2, 3, 1, 2, 2.99)).toBe(false);
    });
});
