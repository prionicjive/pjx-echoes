import { afterEach, describe, expect, it, vi } from 'vitest';
import { distinctColors, hslToRgb, randomColor, rgbToHex, rgbToHsl } from './ColorMath';
import { hexToRgb } from '../testing/colorHelpers';

afterEach(() => vi.restoreAllMocks());

describe('ColorMath palette + HSL', () => {
    it('rgbToHex packs channels', () => {
        expect(rgbToHex(255, 128, 64)).toBe(0xff8040);
        expect(rgbToHex(...(Object.values(hexToRgb(0x123456)) as [number, number, number]))).toBe(0x123456);
    });
    it('distinctColors returns 16 fresh arrays', () => {
        const a = distinctColors();
        expect(a).toHaveLength(16);
        a.pop();
        expect(distinctColors()).toHaveLength(16);
    });
    it('distinctColors has no duplicates (a repeat lets two exit groups share a color)', () => {
        const colors = distinctColors();
        expect(new Set(colors).size).toBe(colors.length);
    });
    it('randomColor respects brightness bounds (mocked RNG)', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0);
        expect(randomColor(0, 0.5)).toBe(0);
        expect(randomColor(1, 1)).toBe(0xffffff);
    });
    it('rgbToHsl / hslToRgb round-trip the palette', () => {
        for (const c of distinctColors()) {
            const [r, g, b] = [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
            const { h, s, l } = rgbToHsl(r, g, b);
            const back = hslToRgb(h, s, l);
            expect(rgbToHex(back.r, back.g, back.b)).toBe(c);
        }
    });
});
