import { afterEach, describe, expect, it, vi } from 'vitest';
import { ColorUtils } from './ColorUtils';
import { hexToRgb } from '../testing/colorHelpers';

afterEach(() => vi.restoreAllMocks());

describe('ColorUtils', () => {
    it('rgbToHex packs channels', () => {
        expect(ColorUtils.rgbToHex(255, 128, 64)).toBe(0xff8040);
        expect(ColorUtils.rgbToHex(...(Object.values(hexToRgb(0x123456)) as [number, number, number]))).toBe(0x123456);
    });
    it('lighten moves toward white, darken toward black; extremes are fixed points', () => {
        expect(ColorUtils.lighten(0x448aff, 1)).toBe(0xffffff);
        expect(ColorUtils.darken(0x448aff, 1)).toBe(0x000000);
        expect(ColorUtils.lighten(0x448aff, 0)).toBe(0x448aff);
        const lum = (c: number) => { const { r, g, b } = hexToRgb(c); return r + g + b; };
        expect(lum(ColorUtils.lighten(0x448aff, 0.3))).toBeGreaterThan(lum(0x448aff));
        expect(lum(ColorUtils.darken(0x448aff, 0.3))).toBeLessThan(lum(0x448aff));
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

    describe('lerp', () => {
        it('returns the endpoints at t = 0 and t = 1', () => {
            expect(ColorUtils.lerp(0xff8040, 0x102030, 0)).toBe(0xff8040);
            expect(ColorUtils.lerp(0xff8040, 0x102030, 1)).toBe(0x102030);
        });
        it('interpolates each channel and rounds', () => {
            expect(ColorUtils.lerp(0x000000, 0xff0000, 0.5)).toBe(0x800000);
            expect(ColorUtils.lerp(0x000000, 0xffffff, 0.25)).toBe(0x404040);
            expect(ColorUtils.lerp(0xff0000, 0x0000ff, 0.5)).toBe(0x800080);
        });
    });

    describe('lerpRgb01', () => {
        it('matches the hex lerp when the endpoints are exact 8-bit values', () => {
            const f = (hex: number): [number, number, number] => [(hex >> 16 & 0xff) / 255, (hex >> 8 & 0xff) / 255, (hex & 0xff) / 255];
            for (const t of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
                expect(ColorUtils.lerpRgb01(f(0x204060), f(0xe0a010), t)).toBe(ColorUtils.lerp(0x204060, 0xe0a010, t));
            }
        });
        it('clamps channels to [0, 1] when t overshoots', () => {
            expect(ColorUtils.lerpRgb01([0, 0, 0], [1, 1, 1], 2)).toBe(0xffffff);
            expect(ColorUtils.lerpRgb01([0, 0, 0], [1, 1, 1], -1)).toBe(0x000000);
        });
        it('interpolates unquantized float endpoints', () => {
            expect(ColorUtils.lerpRgb01([0.1, 0.2, 0.3], [0.5, 0.6, 0.7], 0.5)).toBe((77 << 16) | (102 << 8) | 128);
        });
    });
});
