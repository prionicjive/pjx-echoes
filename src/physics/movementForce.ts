// Pure movement force (no Planck): the force Player applies each physics step while steering.
import { MovementConfig } from '../config/MovementConfig';
import type { Point } from '../utils/types';

/** Rate the movement tuning was made at, and the fixed physics step rate (`PhysicsConfig.Step.hz`, pinned by a test). */
export const MOVEMENT_REFERENCE_HZ = 60;

/**
 * Constant steering force (newtons) along a unit `direction`, scaled by `intensity` (0..1, stick magnitude).
 *
 * Deliberately NOT multiplied by dt: Planck's `world.step(dt)` already integrates force over dt (v += dt * F / m),
 * so a dt-scaled force grew velocity by dt² and acceleration fell with the refresh rate (144 Hz reached well under
 * half the 60 Hz speed after one second). Since T14 physics steps at a fixed 60 Hz (`FixedStepClock`) and
 * `Player.fixedUpdate` applies this force once per step, so every display rate integrates the same steps; it
 * equals the old `forceFactorPerSecond * (1 / 60)`, so the tuned 60 Hz feel is unchanged.
 */
export function movementForce(
    direction: Point,
    intensity: number,
    forceFactorPerSecond: number = MovementConfig.forceFactorPerSecond
): Point {
    const scale = (forceFactorPerSecond / MOVEMENT_REFERENCE_HZ) * intensity;
    return { x: direction.x * scale, y: direction.y * scale };
}
