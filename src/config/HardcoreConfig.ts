/**
 * Hardcore Mode (`ModeSettings.hardcore`, `?debug` key 4): entities are faded by the player-view lightmap
 * through `LightFalloffFilter`. The filter reads the lightmap's brightest channel (skin-independent) and maps it
 * with `smoothstep(maskFadeStart, maskFadeEnd, lum)`.
 *
 * The player light peaks at 0.6 (gradient texture) x alpha 0.5..0.9 (flicker) = 0.30..0.54 at its centre and
 * falls off linearly to 0 at its radius, so `maskFadeEnd` stays well below the lowest flicker dip: the player
 * orb and its surroundings stay fully opaque, and only the outer rim of the light fades.
 */
export const HardcoreConfig = Object.freeze({
    maskFadeStart: 0.015,
    maskFadeEnd: 0.12,
});
