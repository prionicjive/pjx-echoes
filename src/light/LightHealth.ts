// Pure (no PIXI / GSAP / DOM): the player's light is their health. Health is the light's base radius (meters, the
// target the hit / torch tweens head for); the drawn radius follows it. Light.ts applies these; tests pin them.

/**
 * The lowest "out" threshold `lightIsOut` accepts (meters): absorbs float residue such as `2.0000000004 - 2` even if
 * a caller passes 0. The game's threshold is `Config.Player.lightOutRadius`, well above this.
 */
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

/** How a Stalker's sting changes the light (`Config.Player`). */
export interface StingRule {
    /** The sting that puts the light out, whatever its size (3: the third). */
    stingsToFadeOut: number;
    /** Meters an earlier sting costs. */
    lightRadiusDecrement: number;
    /** An earlier sting never takes the light below this (meters), so only the last sting or the fade puts it out. */
    stingFloorRadius: number;
}

/**
 * The base radius after the player's `sting`-th sting since the light was lit (1 = the first). The
 * `stingsToFadeOut`-th puts it out (0) however many torches grew it, so the count never depends on the light's size;
 * an earlier one costs `lightRadiusDecrement` but stops at `stingFloorRadius`, and never raises a light the fade
 * already took below that floor.
 */
export function stungRadius(base: number, sting: number, rule: Readonly<StingRule>): number {
    if (sting >= rule.stingsToFadeOut) return 0;
    if (!(base > rule.stingFloorRadius)) return base;
    return Math.max(base - rule.lightRadiusDecrement, rule.stingFloorRadius);
}

/**
 * True when a light of this base radius is out: at or below `outRadius` (`Config.Player.lightOutRadius`, a radius that
 * still reads past the orb, so the run ends when the light looks gone, not seconds later; #160), never below
 * `LIGHT_OUT_RADIUS`. NaN and negatives are out too; a NaN `outRadius` falls back to `LIGHT_OUT_RADIUS`.
 */
export function lightIsOut(base: number, outRadius: number): boolean {
    return !(base > (outRadius > LIGHT_OUT_RADIUS ? outRadius : LIGHT_OUT_RADIUS));
}
