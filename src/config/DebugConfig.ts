/**
 * Defaults for the `?debug` flags (core/DebugFlags). Frozen: nothing mutates config, the live toggle state
 * lives in `createDebugFlags`. Normal play (no `?debug`) always runs on exactly these values.
 */
export const DebugConfig = Object.freeze({
    showDebugText: false,
    showWallRim: false, // Key 2: outline the rounded cave walls (Config.WallRender rim*)
    showCollisionMarkers: false, // Key 3
    showContourWireframe: false, // Key 5
    showLights: true, // Key 1
    // Key 4 is not a debug flag: it toggles the persisted Hardcore Mode (`ModeSettings`)
    showMapReveal: true, // Key 6: hides the Sentry map-reveal layer (via `renderable`, so reveal()/clear() cannot undo it)
});
