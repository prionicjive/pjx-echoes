/**
 * Hardcore Mode (`ModeSettings.hardcore`, `?debug` Hardcore button): entities are faded by the player-view lightmap
 * through `LightFalloffFilter`: `smoothstep(maskFadeStart, maskFadeEnd, lum / peak)`, where `lum` is the
 * lightmap's brightest channel (skin-independent) and `peak` the player light's current centre brightness
 * (`HardcoreMask.lightmapPeak`). Both edges are fractions of that peak, so they hold at any flicker alpha,
 * spawn alpha or Anti sting dip. The player gradient is linear (1 at the centre, 0 at the radius): with these
 * values entities are fully opaque out to 60% of the radius and fade out over the last 40% (pinned in
 * `HardcoreMask.test.ts`). Other lights fade on the same curve in Hardcore Mode (`HardcoreMask.lightVisibility`).
 */
export const HardcoreConfig = Object.freeze({
    maskFadeStart: 0.03,
    maskFadeEnd: 0.4,
});
