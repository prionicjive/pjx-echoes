import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRandomInt, isNumberInRange, radiansToDegrees } from './mathHelpers';
import { MathUtils } from '../utils/MathUtils';

afterEach(() => vi.restoreAllMocks());

describe('mathHelpers', () => {
    it('radiansToDegrees inverts MathUtils.degreesToRadians', () => {
        expect(radiansToDegrees(Math.PI)).toBeCloseTo(180);
        expect(MathUtils.degreesToRadians(radiansToDegrees(1.234))).toBeCloseTo(1.234);
    });
    it('isNumberInRange is inclusive and order-independent', () => {
        expect(isNumberInRange(5, 0, 10)).toBe(true);
        expect(isNumberInRange(5, 10, 0)).toBe(true);
        expect(isNumberInRange(0, 0, 10)).toBe(true);
        expect(isNumberInRange(10, 0, 10)).toBe(true);
        expect(isNumberInRange(11, 0, 10)).toBe(false);
    });
    it('getRandomInt covers [min, max) using Math.random', () => {
        const rnd = vi.spyOn(Math, 'random');
        rnd.mockReturnValue(0);
        expect(getRandomInt(2, 6)).toBe(2);
        rnd.mockReturnValue(0.999999);
        expect(getRandomInt(2, 6)).toBe(5);
    });
});
