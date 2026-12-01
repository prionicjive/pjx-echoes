import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { MOVEMENT_REFERENCE_HZ, movementForce } from './movementForce';

const K = Config.Movement.forceFactorPerSecond;
const MASS = Math.PI * Config.Player.radius ** 2 * (EntitiesConfig.Player.body?.fixture.density ?? NaN); // Planck circle mass
const DAMPING = Config.Physics.Player.linearDamping;

/**
 * Speed after holding a direction from rest for `seconds` at `hz`, mirroring one frame of the game:
 * Player.applyDirectionalForce re-aims the velocity at min(speed, maxSpeed), then applies the force, then
 * world.step(h) integrates it the way Planck's solver does (semi-implicit Euler, then linear damping):
 *   v = (v + h * F / m) / (1 + h * linearDamping)
 * Analytic, because tests never step Planck (CLAUDE.md "Tests"). Motion stays on one axis, so speed = v.
 */
function speedAfter(hz: number, forceAt: (dt: number) => number, seconds = 1): number {
    const h = 1 / hz;
    let v = 0;
    for (let i = 0; i < Math.round(hz * seconds); i++) {
        v = Math.min(v, Config.Movement.maxSpeed);
        v = (v + (h * forceAt(h)) / MASS) / (1 + h * DAMPING);
    }
    return v;
}

const fixedForce = () => movementForce({ x: 1, y: 0 }, 1).x;
/** The pre-fix formula: forceFactorPerSecond * dt, integrated over dt again by Planck (dt² growth). */
const legacyForce = (dt: number) => K * dt;

describe('movementForce', () => {
    it('points along the direction and scales with intensity', () => {
        const up = movementForce({ x: 0, y: -1 }, 1);
        expect(up.x).toBeCloseTo(0, 12);
        expect(up.y).toBeCloseTo(-K / 60, 12);
        const half = movementForce({ x: 0.6, y: 0.8 }, 0.5);
        expect(half.x).toBeCloseTo(0.6 * 0.5 * K / 60, 12);
        expect(half.y).toBeCloseTo(0.8 * 0.5 * K / 60, 12);
        expect(movementForce({ x: 1, y: 0 }, 0)).toEqual({ x: 0, y: 0 });
    });

    it('equals the old dt-scaled force at exactly 60 Hz (tuned feel unchanged)', () => {
        expect(MOVEMENT_REFERENCE_HZ).toBe(60);
        expect(fixedForce()).toBeCloseTo(legacyForce(1 / 60), 12);
    });

    it('reaches the same speed after 1 s at 30, 60, 120 and 144 Hz', () => {
        const at60 = speedAfter(60, fixedForce);
        // Still accelerating at 1 s (below maxSpeed), so this compares acceleration, not the cap
        expect(at60).toBeGreaterThan(1);
        expect(at60).toBeLessThan(Config.Movement.maxSpeed);
        for (const hz of [30, 120, 144]) {
            // Only semi-implicit Euler's O(dt) discretisation error is left (about 0.4% across 30-144 Hz)
            expect(Math.abs(speedAfter(hz, fixedForce) - at60) / at60).toBeLessThan(0.01);
        }
    });

    it('pins the bug: the dt-scaled force was frame-rate dependent', () => {
        const at60 = speedAfter(60, legacyForce);
        expect(at60).toBeCloseTo(speedAfter(60, fixedForce), 9);
        expect(speedAfter(144, legacyForce) / at60).toBeLessThan(0.5);
        expect(speedAfter(30, legacyForce) / at60).toBeGreaterThan(1.2);
    });
});
