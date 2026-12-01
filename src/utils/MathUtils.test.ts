import { afterEach, describe, expect, it, vi } from 'vitest';
import { MathUtils } from './MathUtils';

afterEach(() => vi.restoreAllMocks());

describe('MathUtils', () => {
    it('converts degrees to radians', () => {
        expect(MathUtils.degreesToRadians(90)).toBeCloseTo(Math.PI / 2);
        expect(MathUtils.degreesToRadians(180)).toBeCloseTo(Math.PI);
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
