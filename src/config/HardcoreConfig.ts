/**
 * Masked play (the default since #139, once "Hardcore Mode"; `ModeSettings.masked`, `?debug` Masked button): entities are faded by the player-view lightmap
 * through `LightFalloffFilter`: `smoothstep(maskFadeStart, maskFadeEnd, lum / peak)`, where `lum` is the
 * lightmap's brightest channel (skin-independent) and `peak` the player light's current centre brightness
 * (`HardcoreMask.lightmapPeak`). Both edges are fractions of that peak, so they hold at any flicker alpha,
 * spawn alpha or sting dip. The player gradient is linear (1 at the centre, 0 at the radius): with these
 * values entities are fully opaque out to 60% of the radius and fade out over the last 40% (pinned in
 * `HardcoreMask.test.ts`). Other lights fade on the same curve in masked play (`HardcoreMask.lightVisibility`).
 *
 * Masked play otherwise uses these values: every masked cave starts zoomed in at `startZoom`
 * (`Config.Camera.Zoom` range unchanged, so the player can still pull back until the next cave).
 */
export const HardcoreConfig = Object.freeze({
    maskFadeStart: 0.03,
    maskFadeEnd: 0.4,
    /** Camera zoom every masked cave starts at (near `Config.Camera.Zoom.maxZoom`). */
    startZoom: 1.8,
    /** Zoom the camera eases out to when the last Stalker in a cave dies (#123); a wider view is never pulled in. */
    clearZoom: 1.3,
});
