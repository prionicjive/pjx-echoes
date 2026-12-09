import { describe, expect, it } from 'vitest';
import { PulseFrontTracker, pulseReachesDisc, type PulseFront, type WallBlocks } from './PulseFront';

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

/** Ray vs vertical wall segments { x, y0, y1 }: the test's rock. */
function wallsAt(walls: { x: number; y0: number; y1: number }[]): WallBlocks {
    return (ox, oy, dx, dy, maxT) => walls.some(w => {
        if (Math.abs(dx) < 1e-12) return false;
        const t = (w.x - ox) / dx;
        if (t < 0 || t > maxT) return false;
        const y = oy + dy * t;
        return y >= w.y0 && y <= w.y1;
    });
}

describe('pulseReachesDisc (RISK-6)', () => {
    // A Stalker (r 0.5) 10 m from the origin, centre 0.3 m above the line of fire
    const cx = 10, cy = 0.3, r = 0.5;
    // A corner at x = 5 whose top (0.25) hides the centre: the shadow edge reaches y 0.5 at x 10, so the disc's top
    // (y 0.5 to 0.8) is in view
    const corner = wallsAt([{ x: 5, y0: -10, y1: 0.25 }]);

    it('the old single ray to the centre is blocked by the corner (the bug)', () => {
        const d = Math.hypot(cx, cy);
        expect(corner(0, 0, cx / d, cy / d, d - r)).toBe(true);
    });

    it('a half-exposed disc is hit through its visible side', () => {
        expect(pulseReachesDisc(0, 0, cx, cy, r, corner)).toBe(true);
    });

    it('a fully hidden disc is shielded', () => {
        expect(pulseReachesDisc(0, 0, cx, cy, r, wallsAt([{ x: 5, y0: -10, y1: 10 }]))).toBe(false);
        // Taller corner: the shadow edge clears the disc's top
        expect(pulseReachesDisc(0, 0, cx, cy, r, wallsAt([{ x: 5, y0: -10, y1: 0.6 }]))).toBe(false);
    });

    it('open air hits; so does an origin inside the disc (no ray cast)', () => {
        expect(pulseReachesDisc(0, 0, cx, cy, r, wallsAt([]))).toBe(true);
        const never: WallBlocks = () => { throw new Error('no ray expected'); };
        expect(pulseReachesDisc(10.2, 0.3, cx, cy, r, never)).toBe(true);
    });

    it('stops each ray at the disc surface: rock behind the near edge does not shield it', () => {
        // A wall just past the disc's near surface (x 9.6) on every line: the rays end at the surface (x ≤ 9.5)
        expect(pulseReachesDisc(0, 0, cx, 0, r, wallsAt([{ x: 9.6, y0: -10, y1: 10 }]))).toBe(true);
    });
});
