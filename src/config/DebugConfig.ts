/**
 * Defaults for the `?debug` flags (core/DebugFlags). Frozen: nothing mutates config, the live toggle state
 * lives in `createDebugFlags`. Normal play (no `?debug`) always runs on exactly these values.
 * Each flag is one button in the `?debug` overlay's DEBUG row (dev/DebugOverlay). The Hardcore button there is not
 * a debug flag: it toggles the persisted Hardcore Mode (`ModeSettings`).
 */
export const DebugConfig = Object.freeze({
    showWallRim: false, // Wall Rim: outline the rounded cave walls (Config.WallRender rim*)
    showCollisionMarkers: false, // Collisions: edge-impact markers
    showContourWireframe: false, // Wireframe: the smooth contour wireframe
    showMapReveal: true, // Map Reveal: hides the Sentry map-reveal layer (via `renderable`, so reveal()/clear() cannot undo it)
    stalkerAlwaysKnows: false, // Stalker: the 'always knows' pursuit strategy instead of 'senses' (read live every step)
});
