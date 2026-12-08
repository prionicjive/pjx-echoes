import { describe, expect, it } from 'vitest';
import { canSkipHold } from './HoldGate';

describe('canSkipHold', () => {
    it('never outside a hold', () => {
        expect(canSkipHold(null, 10_000, 0)).toBe(false);
    });

    it('only once the minimum has passed', () => {
        expect(canSkipHold(1000, 1349, 0.35)).toBe(false);
        expect(canSkipHold(1000, 1350, 0.35)).toBe(true);
        expect(canSkipHold(1000, 9000, 0.35)).toBe(true);
    });

    it('never on NaN times', () => {
        expect(canSkipHold(NaN, 5000, 0.35)).toBe(false);
        expect(canSkipHold(1000, NaN, 0.35)).toBe(false);
    });
});
