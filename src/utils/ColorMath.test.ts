import { afterEach, describe, expect, it, vi } from 'vitest';
import { bloomClip, bloomWeight, distinctColors, hslToRgb, randomColor, rgbToHex, rgbToHsl } from './ColorMath';
import { hexToRgb } from '../testing/colorHelpers';
import { DepthScalingConfig, ProcGenLevelsConfig } from '../config/ProcGenLevelsConfig';

afterEach(() => vi.restoreAllMocks());

describe('ColorMath palette + HSL', () => {
    it('rgbToHex packs channels', () => {
        expect(rgbToHex(255, 128, 64)).toBe(0xff8040);
        expect(rgbToHex(...(Object.values(hexToRgb(0x123456)) as [number, number, number]))).toBe(0x123456);
    });
    it('distinctColors returns fresh arrays, enough for every exit group of a cave', () => {
        const a = distinctColors();
        const maxExits = Math.max(ProcGenLevelsConfig.Standard.numExits, ...DepthScalingConfig.ramp.map(k => k.numExits));
        expect(a.length).toBeGreaterThanOrEqual(maxExits);
        a.pop();
        expect(distinctColors()).toHaveLength(a.length + 1);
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

describe('bloomWeight (BloomCrtFilter extract twin)', () => {
    it('knee 0 is the hard cutoff: strictly above the threshold', () => {
        expect(bloomWeight(0.49, 0.5, 0)).toBe(0);
        expect(bloomWeight(0.5, 0.5, 0)).toBe(0);
        expect(bloomWeight(0.5001, 0.5, 0)).toBe(1);
    });

    it('a soft knee eases in around the threshold, continuously and monotonically', () => {
        expect(bloomWeight(0.39, 0.5, 0.1)).toBe(0);
        expect(bloomWeight(0.5, 0.5, 0.1)).toBeCloseTo(0.5, 12);
        expect(bloomWeight(0.61, 0.5, 0.1)).toBe(1);
        let prev = 0;
        for (let b = 0.38; b <= 0.62; b += 0.005) {
            const w = bloomWeight(b, 0.5, 0.1);
            expect(w).toBeGreaterThanOrEqual(prev);
            expect(w - prev).toBeLessThan(0.06); // no jump: the hard cutoff jumps by 1
            prev = w;
        }
    });
});

describe('bloomClip (BloomCrtFilter combine twin, light bleed fix)', () => {
    const cyan: [number, number, number] = [0.2, 0.87, 1];
    const gold: [number, number, number] = [1, 0.8, 0];
    const sum = (a: readonly number[], b: readonly number[]) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]] as const;

    it('leaves in-range colours alone', () => {
        expect(bloomClip(0.2, 0.5, 0.9)).toEqual([0.2, 0.5, 0.9]);
        expect(bloomClip(0.2, 0.5, 0.9, false)).toEqual([0.2, 0.5, 0.9]);
    });

    it('keeps an overbright glow its own hue instead of washing it toward white', () => {
        const [r, g, b] = bloomClip(...sum(cyan, cyan)); // the orb plus its own bloom
        expect(b).toBe(1);
        expect(r / b).toBeCloseTo(cyan[0] / cyan[2], 9);
        expect(g / b).toBeCloseTo(cyan[1] / cyan[2], 9);
        expect(bloomClip(...sum(cyan, cyan), false)).toEqual([0.4, 1, 1]); // the old clamp: two thirds of the way to white
    });

    it('two overlapping glows (orb on a torch) never become white', () => {
        const over = sum(sum(cyan, gold), sum(cyan, gold)); // both, plus their bloom
        expect(bloomClip(...over, false)).toEqual([1, 1, 1]);
        const [r, g, b] = bloomClip(...over);
        expect(Math.min(r, g, b)).toBeLessThan(0.6);
        expect(Math.max(r, g, b)).toBe(1);
    });
});
