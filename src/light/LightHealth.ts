// Pure (no PIXI / GSAP / DOM): the player's light is their health. Health is the light's base radius (meters, the
// target the hit / torch tweens head for); the drawn radius follows it. Light.ts applies these; tests pin them.

/** At or below this base radius (meters) the light is out: also absorbs float residue such as `2.0000000004 - 2`. */
export const LIGHT_OUT_RADIUS = 0.01;

/** The base radius after fading by `delta` meters: never below 0; a non-positive or NaN `delta` changes nothing. */
export function fadeRadius(base: number, delta: number): number {
    if (!(delta > 0)) return base;
    return Math.max(0, base - delta);
}

/**
 * The drawn radius after the base radius went from `before` to `after`: scaled by the same ratio, so a drawn radius
 * that differs from the base (spawn jitter, the tail of a tween) reaches 0 together with it. 0 whenever either base
 * is 0 or less (or NaN), never negative, never NaN or Infinity.
 */
export function scaleDrawnRadius(drawn: number, before: number, after: number): number {
    if (!(before > 0) || !(after > 0) || !(drawn > 0)) return 0;
    return drawn * (after / before);
}

/** True when a light of this base radius is out (NaN and negatives too). */
export function lightIsOut(base: number): boolean {
    return !(base > LIGHT_OUT_RADIUS);
}
