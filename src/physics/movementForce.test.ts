import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { FixedStepClock } from './FixedStep';
import { MOVEMENT_REFERENCE_HZ, inPointerStopZone, movementForce, pointerAtRest, snapSpeed, turnToward, worldToScreenPx } from './movementForce';

const K = Config.Movement.forceFactorPerSecond;
const MASS = Math.PI * Config.Player.radius ** 2 * (EntitiesConfig.Player.body?.fixture.density ?? NaN); // Planck circle mass
const DAMPING = EntitiesConfig.Player.body?.linearDamping ?? NaN;

/**
 * One physics step of holding a direction, mirroring the game: Player.fixedUpdate re-aims the velocity at
 * min(speed, maxSpeed), then applies the force, then world.step(h) integrates it the way Planck's solver does
 * (semi-implicit Euler, then linear damping):
 *   v = (v + h * F / m) / (1 + h * linearDamping)
 * Analytic, because tests never step Planck (CLAUDE.md "Tests"). Motion stays on one axis, so speed = v.
 */
function step(v: number, h: number, force: number): number {
    v = Math.min(v, Config.Movement.maxSpeed);
    return (v + (h * force) / MASS) / (1 + h * DAMPING);
}

/** Before T14: one variable step of the frame's dt per frame, at `hz`. */
function speedAfterVariable(hz: number, forceAt: (dt: number) => number, seconds = 1): number {
    const h = 1 / hz;
    let v = 0;
    for (let i = 0; i < Math.round(hz * seconds); i++) v = step(v, h, forceAt(h));
    return v;
}

/** Since T14: the game's `FixedStepClock` turns `hz` display frames into fixed 60 Hz steps. */
function speedAfterFixed(hz: number, seconds = 1): number {
    const { hz: stepHz, maxSubSteps, snapMs } = Config.Physics.Step;
    const clock = new FixedStepClock(1 / stepHz, maxSubSteps, snapMs / 1000);
    let v = 0;
    for (let i = 0; i < Math.round(hz * seconds); i++) {
        for (let n = clock.advance(1 / hz); n > 0; n--) v = step(v, 1 / stepHz, fixedForce());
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

    it('physics steps at the tuning rate, so the 60 Hz feel is exact', () => {
        expect(Config.Physics.Step.hz).toBe(MOVEMENT_REFERENCE_HZ);
    });

    it('fixed step (T14): exactly the same speed after 1 s at every display rate', () => {
        const at60 = speedAfterFixed(60);
        // Still accelerating at 1 s (below maxSpeed), so this compares acceleration, not the cap
        expect(at60).toBeGreaterThan(1);
        expect(at60).toBeLessThan(Config.Movement.maxSpeed);
        expect(at60).toBeCloseTo(speedAfterVariable(60, fixedForce), 12); // T14 changed nothing at 60 Hz
        for (const hz of [30, 50, 120, 144]) {
            // Every rate integrates the identical sequence of 60 Hz steps: no discretisation error is left
            expect(speedAfterFixed(hz), `${hz} Hz`).toBeCloseTo(at60, 12);
        }
    });

    it('variable step (before T14): the constant force matched to within Euler error', () => {
        const at60 = speedAfterVariable(60, fixedForce);
        for (const hz of [30, 120, 144]) {
            // Only semi-implicit Euler's O(dt) discretisation error (about 0.4% across 30-144 Hz)
            expect(Math.abs(speedAfterVariable(hz, fixedForce) - at60) / at60).toBeLessThan(0.01);
        }
    });

    it('pins the bug: the dt-scaled force was frame-rate dependent', () => {
        const at60 = speedAfterVariable(60, legacyForce);
        expect(at60).toBeCloseTo(speedAfterVariable(60, fixedForce), 9);
        expect(speedAfterVariable(144, legacyForce) / at60).toBeLessThan(0.5);
        expect(speedAfterVariable(30, legacyForce) / at60).toBeGreaterThan(1.2);
    });
});

describe('pointer stop zone (BUG-2, #137)', () => {
    const PPM = Config.PixelsPerMeter;
    const R = Config.Player.radius;
    const body = { x: 12.3, y: 7.9 }; // meters
    const offset = { x: -140, y: 55 }; // world container position (px)

    it('maps world px to screen px as world * scale + container offset', () => {
        expect(worldToScreenPx({ x: 100, y: 40 }, 2, offset)).toEqual({ x: 60, y: 135 });
    });

    it('a pointer held on the ball center stops it at every zoom', () => {
        for (const scale of [0.5, 1, 1.8, 3]) {
            // Center-anchored sprite: sprite.x/y = body * PPM (what World feeds handleInput)
            const ball = worldToScreenPx({ x: body.x * PPM, y: body.y * PPM }, scale, offset);
            expect(inPointerStopZone(ball, ball, scale, PPM)).toBe(true);
            // Anywhere inside the drawn orb (its radius on screen, just under the zone's half meter)
            const rim = { x: ball.x + R * PPM * scale * Math.SQRT1_2, y: ball.y - R * PPM * scale * Math.SQRT1_2 };
            expect(inPointerStopZone(ball, rim, scale, PPM)).toBe(true);
            // Past the zone it steers
            const outside = { x: ball.x + (PPM / 2) * scale + 1, y: ball.y };
            expect(inPointerStopZone(ball, outside, scale, PPM)).toBe(false);
        }
    });

    it('measured from the old top-left corner, the ball center was outside the zone (the bug)', () => {
        const scale = 1;
        const corner = worldToScreenPx({ x: (body.x - R) * PPM, y: (body.y - R) * PPM }, scale, offset);
        const center = worldToScreenPx({ x: body.x * PPM, y: body.y * PPM }, scale, offset);
        expect(inPointerStopZone(corner, center, scale, PPM)).toBe(false);
    });
});

describe('snapSpeed (pointer snap, no hop behind the heading)', () => {
    it('keeps the speed already heading the new way, none behind', () => {
        expect(snapSpeed({ x: 3, y: 0 }, { x: 1, y: 0 }, 3)).toBeCloseTo(3);
        expect(snapSpeed({ x: 3, y: 0 }, { x: Math.SQRT1_2, y: Math.SQRT1_2 }, 3)).toBeCloseTo(3 * Math.SQRT1_2);
        expect(snapSpeed({ x: 3, y: 0 }, { x: 0, y: 1 }, 3)).toBeCloseTo(0);
        expect(snapSpeed({ x: 3, y: 0 }, { x: -1, y: 0 }, 3)).toBe(0);
        expect(snapSpeed({ x: 0, y: 0 }, { x: 1, y: 0 }, 0)).toBe(0);
    });
});

describe('turnToward (thrust coast steering)', () => {
    it('turns by at most the step angle and keeps the speed', () => {
        const v = turnToward({ x: 2, y: 0 }, { x: 0, y: 1 }, Math.PI / 4);
        expect(Math.hypot(v.x, v.y)).toBeCloseTo(2);
        expect(Math.atan2(v.y, v.x)).toBeCloseTo(Math.PI / 4);
        const w = turnToward({ x: 2, y: 0 }, { x: 0, y: -1 }, Math.PI);
        expect(w.x).toBeCloseTo(0);
        expect(w.y).toBeCloseTo(-2);
    });
    it('takes the short way round and leaves a stopped ball stopped', () => {
        const v = turnToward({ x: -1, y: 0.01 }, { x: -1, y: -0.01 }, 1);
        expect(v.x).toBeCloseTo(-1);
        expect(turnToward({ x: 0, y: 0 }, { x: 1, y: 0 }, 1)).toEqual({ x: 0, y: 0 });
    });
});

describe('pointerAtRest', () => {
    it('counts a fresh press and a still pointer as resting', () => {
        expect(pointerAtRest(null, { x: 10, y: 10 }, 2)).toBe(true);
        expect(pointerAtRest({ x: 10, y: 10 }, { x: 11, y: 11 }, 2)).toBe(true);
    });

    it('counts a pointer dragged across the orb as passing', () => {
        expect(pointerAtRest({ x: 10, y: 10 }, { x: 18, y: 10 }, 2)).toBe(false);
    });
});
