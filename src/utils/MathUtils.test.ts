import { afterEach, describe, expect, it, vi } from 'vitest';
import { MathUtils } from './MathUtils';

afterEach(() => vi.restoreAllMocks());

describe('MathUtils', () => {
    it('converts degrees and radians', () => {
        expect(MathUtils.radiansToDegrees(Math.PI)).toBeCloseTo(180);
        expect(MathUtils.degreesToRadians(90)).toBeCloseTo(Math.PI / 2);
        expect(MathUtils.degreesToRadians(MathUtils.radiansToDegrees(1.234))).toBeCloseTo(1.234);
    });
    it('isNumberInRange is inclusive and order-independent', () => {
        expect(MathUtils.isNumberInRange(5, 0, 10)).toBe(true);
        expect(MathUtils.isNumberInRange(5, 10, 0)).toBe(true);
        expect(MathUtils.isNumberInRange(0, 0, 10)).toBe(true);
        expect(MathUtils.isNumberInRange(10, 0, 10)).toBe(true);
        expect(MathUtils.isNumberInRange(11, 0, 10)).toBe(false);
    });
    it('getRandomInt covers [min, max) using Math.random', () => {
        const rnd = vi.spyOn(Math, 'random');
        rnd.mockReturnValue(0);
        expect(MathUtils.getRandomInt(2, 6)).toBe(2);
        rnd.mockReturnValue(0.999999);
        expect(MathUtils.getRandomInt(2, 6)).toBe(5);
    });
    it('getRandomFloat maps Math.random onto the range', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
        expect(MathUtils.getRandomFloat(10, 20)).toBe(15);
    });
    it('getRandomAngleInSpread stays within +/- spread/2', () => {
        const rnd = vi.spyOn(Math, 'random');
        rnd.mockReturnValue(0);
        expect(MathUtils.getRandomAngleInSpread(1, 0.4)).toBeCloseTo(0.8);
        rnd.mockReturnValue(1);
        expect(MathUtils.getRandomAngleInSpread(1, 0.4)).toBeCloseTo(1.2);
    });
});
