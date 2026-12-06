import { describe, expect, it } from 'vitest';
import { PulseFrontTracker, type PulseFront } from './PulseFront';

const front = (id: number, radius: number): PulseFront => ({ id, originX: 0, originY: 0, radius });

describe('PulseFrontTracker.reached', () => {
    it('fires once, the first frame the front reaches the point', () => {
        const t = new PulseFrontTracker();
        expect(t.reached(front(1, 4), 5, 0, 0.35)).toBe(false);
        expect(t.reached(front(1, 4.7), 5, 0, 0.35)).toBe(true);
        expect(t.reached(front(1, 6), 5, 0, 0.35)).toBe(false);
    });

    it('catches something that moved inward past the front between frames (disc, not band)', () => {
        const t = new PulseFrontTracker();
        expect(t.reached(front(1, 3), 3.6, 0, 0.35)).toBe(false);
        // Next frame the front is at 3.2 but the target already moved to 2.5: inside the disc, still caught
        expect(t.reached(front(1, 3.2), 2.5, 0, 0.35)).toBe(true);
    });

    it('a target occluded when the front passed is not hit later by the same pulse', () => {
        const t = new PulseFrontTracker();
        // The caller tested line of sight on this call (say a wall was in the way) and discarded it
        expect(t.reached(front(1, 5), 4, 0, 0.35)).toBe(true);
        expect(t.reached(front(1, 9), 4, 0, 0.35)).toBe(false);
    });

    it('a new pulse id fires again', () => {
        const t = new PulseFrontTracker();
        expect(t.reached(front(1, 5), 4, 0, 0)).toBe(true);
        expect(t.reached(front(2, 5), 4, 0, 0)).toBe(true);
    });
});

describe('PulseFrontTracker.isNew', () => {
    it('is true once per pulse id, independent of reached()', () => {
        const t = new PulseFrontTracker();
        expect(t.isNew(front(1, 0.2))).toBe(true);
        expect(t.isNew(front(1, 0.4))).toBe(false);
        expect(t.reached(front(1, 5), 1, 0, 0)).toBe(true);
        expect(t.isNew(front(2, 0.2))).toBe(true);
    });
});
