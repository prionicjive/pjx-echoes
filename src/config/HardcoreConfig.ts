/**
 * Masked play (the default since #139, once "Hardcore Mode"; `ModeSettings.masked`, `?debug` Masked button): entities are faded by the player-view lightmap
 * through `LightFalloffFilter`: `smoothstep(maskFadeStart, maskFadeEnd, lum / peak)`, where `lum` is the
 * lightmap's brightest channel (skin-independent) and `peak` the player light's current centre brightness
 * (`HardcoreMask.lightmapPeak`). Both edges are fractions of that peak, so they hold at any flicker alpha,
 * spawn alpha or sting dip. The player gradient is linear (1 at the centre, 0 at the radius): with these
 * values entities are fully opaque out to 60% of the radius and fade out over the last 40% (pinned in
 * `HardcoreMask.test.ts`). Other lights fade at the same edge in masked play, and dim away from the orb (`otherLightFalloff`, `HardcoreMask.lightVisibility`).
 *
 * Masked play otherwise uses these values: every masked cave starts zoomed in at `startZoom`
 * (`Config.Camera.Zoom` range unchanged, so the player can still pull back until the next cave).
 */
export const HardcoreConfig = Object.freeze({
    maskFadeStart: 0.03,
    maskFadeEnd: 0.4,
    /**
     * How other lights (torches, Sentries, exits, switches) dim away from the orb in masked play: their share is the
     * player light's own brightness (1 at the centre, 0 at the radius) to this power, on top of the fade edge
     * (`HardcoreMask.lightVisibility`). 0 kept them at full strength out to 60% of the radius (the old look, the
     * `?debug` Others A/B), which flooded the view and showed their hard shadow wedges near them ("light bleeding");
     * 1 dims them exactly as the player light dims, which left them barely visible (the 2026-12-05 owner call).
     */
    otherLightFalloff: 0.5,
    /** Camera zoom every masked cave starts at (near `Config.Camera.Zoom.maxZoom`). */
    startZoom: 1.8,
    /** Zoom the camera eases out to when the last Stalker in a cave dies (#123); a wider view is never pulled in. */
    clearZoom: 1.3,
});
