import { describe, expect, it } from 'vitest';
import { adjustBrightness, createGradient, hexToRgb } from './colorHelpers';

describe('colorHelpers', () => {
    it('hexToRgb splits channels', () => {
        expect(hexToRgb(0xff8040)).toEqual({ r: 255, g: 128, b: 64 });
    });
    it('adjustBrightness scales and clamps', () => {
        expect(adjustBrightness(0x804020, 0.5)).toBe(0x402010);
        expect(adjustBrightness(0x804020, 10)).toBe(0xffffff);
        expect(adjustBrightness(0x804020, 0)).toBe(0);
    });
    it('createGradient hits both endpoints', () => {
        expect(createGradient(0x000000, 0xff0000, 3)).toEqual([0x000000, 0x800000, 0xff0000]);
    });
});
