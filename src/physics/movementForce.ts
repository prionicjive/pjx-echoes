// Pure movement force (no Planck): the force Player applies each frame while steering.
import { MovementConfig } from '../config/MovementConfig';
import type { Point } from '../utils/types';

/** Refresh rate the movement tuning was made at: `forceFactorPerSecond` is per frame at this rate. */
export const MOVEMENT_REFERENCE_HZ = 60;

/**
 * Constant steering force (newtons) along a unit `direction`, scaled by `intensity` (0..1, stick magnitude).
 *
 * Deliberately NOT multiplied by the frame's dt: Planck's `world.step(dt)` already integrates force over dt
 * (v += dt * F / m), so a dt-scaled force grew velocity by dt² per frame and acceleration fell with the refresh
 * rate (144 Hz reached well under half the 60 Hz speed after one second). A constant force gives the same
 * acceleration at any rate, and at exactly 60 Hz equals the old `forceFactorPerSecond * (1 / 60)`, so the
 * tuned 60 Hz feel is unchanged.
 */
export function movementForce(
    direction: Point,
    intensity: number,
    forceFactorPerSecond: number = MovementConfig.forceFactorPerSecond
): Point {
    const scale = (forceFactorPerSecond / MOVEMENT_REFERENCE_HZ) * intensity;
    return { x: direction.x * scale, y: direction.y * scale };
}
