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

/** World px to screen px: `world * scale + container offset` (CameraManager's space; docs/rendering-and-input.md). */
export function worldToScreenPx(worldPx: Point, scale: number, containerOffset: Point): Point {
    return { x: worldPx.x * scale + containerOffset.x, y: worldPx.y * scale + containerOffset.y };
}

/**
 * True when a held pointer sits in the stop zone: within half a meter on screen (`pixelsPerMeter / 2 * scale`) of
 * the ball's screen center. `ballScreenPx` must be the body center (sprites are center-anchored, so `sprite.x/y`
 * is it): measured from the old top-left corner the zone missed the ball and a pointer on the orb kept steering (BUG-2).
 */
export function inPointerStopZone(ballScreenPx: Point, pointerScreenPx: Point, scale: number, pixelsPerMeter: number): boolean {
    const distance = Math.hypot(ballScreenPx.x - pointerScreenPx.x, ballScreenPx.y - pointerScreenPx.y);
    return distance <= (pixelsPerMeter / 2) * scale;
}

/**
 * True when a held pointer is resting rather than passing: it moved at most `restPx` screen px since the last input
 * frame (or has no last position, a fresh press). Only a resting pointer in the stop zone stops the ball dead; a
 * pointer dragged across the orb to a new spot let the ball coast, where it once stopped it as if the button had been
 * let go (v0.7.0 playtest, 2026-12-14).
 */
export function pointerAtRest(previous: Point | null, pointer: Point, restPx: number): boolean {
    if (!previous) return true;
    return Math.hypot(pointer.x - previous.x, pointer.y - previous.y) <= restPx;
}

/**
 * Speed kept when a pointer snaps the velocity onto a new direction: the part of the current velocity that already
 * points that way (`speed * cos`), never negative. A click ahead keeps its momentum; a click behind the heading
 * starts from rest instead of flipping the full speed backwards, which read as a hop toward the click (owner
 * play-test, 2026-12-11).
 */
export function snapSpeed(velocity: Point, direction: Point, speed: number): number {
    const len = Math.hypot(velocity.x, velocity.y);
    if (len === 0 || speed <= 0) return 0;
    const cos = (velocity.x * direction.x + velocity.y * direction.y) / len;
    return speed * Math.max(0, cos);
}

/**
 * Turns `velocity` toward the unit `direction` by at most `maxRadians`, keeping its length (Gamepad Thrust: after A
 * is released the stick steers the coasting momentum; owner play-test, 2026-12-11). A zero velocity stays zero.
 */
export function turnToward(velocity: Point, direction: Point, maxRadians: number): Point {
    const len = Math.hypot(velocity.x, velocity.y);
    if (len === 0) return { x: 0, y: 0 };
    const from = Math.atan2(velocity.y, velocity.x);
    let delta = Math.atan2(direction.y, direction.x) - from;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // wrap to [-pi, pi]
    const turn = Math.max(-maxRadians, Math.min(maxRadians, delta));
    return { x: Math.cos(from + turn) * len, y: Math.sin(from + turn) * len };
}
