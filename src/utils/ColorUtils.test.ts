import { afterEach, describe, expect, it, vi } from 'vitest';
import { ColorUtils } from './ColorUtils';

afterEach(() => vi.restoreAllMocks());

describe('ColorUtils', () => {
    it('hexToRgb / rgbToHex round-trip', () => {
        expect(ColorUtils.hexToRgb(0xff8040)).toEqual({ r: 255, g: 128, b: 64 });
        expect(ColorUtils.rgbToHex(255, 128, 64)).toBe(0xff8040);
        expect(ColorUtils.rgbToHex(...(Object.values(ColorUtils.hexToRgb(0x123456)) as [number, number, number]))).toBe(0x123456);
    });
    it('lighten moves toward white, darken toward black; extremes are fixed points', () => {
        expect(ColorUtils.lighten(0x448aff, 1)).toBe(0xffffff);
        expect(ColorUtils.darken(0x448aff, 1)).toBe(0x000000);
        expect(ColorUtils.lighten(0x448aff, 0)).toBe(0x448aff);
        const lum = (c: number) => { const { r, g, b } = ColorUtils.hexToRgb(c); return r + g + b; };
        expect(lum(ColorUtils.lighten(0x448aff, 0.3))).toBeGreaterThan(lum(0x448aff));
        expect(lum(ColorUtils.darken(0x448aff, 0.3))).toBeLessThan(lum(0x448aff));
    });
    it('complementary of red is cyan; applying it twice returns the original', () => {
        expect(ColorUtils.getComplementary(0xff0000)).toBe(0x00ffff);
        expect(ColorUtils.getComplementary(ColorUtils.getComplementary(0xff0000))).toBe(0xff0000);
    });
    it('triadic of red is red, green, blue', () => {
        expect(ColorUtils.getTriadic(0xff0000)).toEqual([0xff0000, 0x00ff00, 0x0000ff]);
    });
    it('analogous keeps the original in the middle', () => {
        expect(ColorUtils.getAnalogous(0xff0000)[1]).toBe(0xff0000);
    });
    it('adjustSaturation(-1) desaturates to grey', () => {
        const { r, g, b } = ColorUtils.hexToRgb(ColorUtils.adjustSaturation(0xff0000, -1));
        expect(r === g && g === b).toBe(true);
    });
    it('adjustBrightness scales and clamps', () => {
        expect(ColorUtils.adjustBrightness(0x804020, 0.5)).toBe(0x402010);
        expect(ColorUtils.adjustBrightness(0x804020, 10)).toBe(0xffffff);
        expect(ColorUtils.adjustBrightness(0x804020, 0)).toBe(0);
    });
    it('createGradient hits both endpoints', () => {
        const g = ColorUtils.createGradient(0x000000, 0xff0000, 3);
        expect(g).toEqual([0x000000, 0x800000, 0xff0000]);
    });
    it('getDistinctColors returns 16 fresh arrays', () => {
        const a = ColorUtils.getDistinctColors();
        expect(a).toHaveLength(16);
        a.pop();
        expect(ColorUtils.getDistinctColors()).toHaveLength(16);
    });
    it('getRandomColor respects brightness bounds (mocked RNG)', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        expect(ColorUtils.getRandomColor(0, 0.5)).toBe(0);
        expect(ColorUtils.getRandomColor(1, 1)).toBe(0xffffff);
    });
    it('toPixiColor wraps the hex', () => {
        expect(ColorUtils.toPixiColor(0xff0000).toNumber()).toBe(0xff0000);
    });
});
