/**
 * Defaults for the `?debug` flags (core/DebugFlags). Frozen: nothing mutates config, the live toggle state
 * lives in `createDebugFlags`. Normal play (no `?debug`) always runs on exactly these values.
 * Each flag is one button in the `?debug` overlay's DEBUG row (dev/DebugOverlay). The Masked button there is not
 * a debug flag: it toggles the persisted masked play (`ModeSettings`, the Full Sight switch's inverse).
 */
export const DebugConfig = Object.freeze({
    showWallRim: false, // Wall Rim: outline the rounded cave walls (Config.WallRender rim*)
    showCollisionMarkers: false, // Collisions: edge-impact markers
    showContourWireframe: false, // Wireframe: the smooth contour wireframe
    showMapReveal: true, // Map Reveal: hides the Sentry map-reveal layer (via `renderable`, so reveal()/clear() cannot undo it)
    stalkerAlwaysKnows: false, // Stalker: the 'always knows' pursuit strategy instead of 'senses' (read live every step)
    stalkerOldSpeed: false, // Stalker speed (#206 A/B): the pre-#206 pursuit speed (scale 1) instead of `StalkerConfig.pursuitSpeedScale` (read live every step)
    mouseHoverSteer: false, // Hover Steer (FEEL-7): the mouse steers with no button held, as the Controls drawer's Mouse follow
    lidarGlowStrokes: false, // Glow strokes (#152 A/B): retained LIDAR glows as stroked Graphics chunks instead of the mesh, from the next cave
    lightFixedRays: false, // Shadows (A/B): lights cast only their fixed rays (the old, stepped shadow edges) instead of adding corner rays (read live every frame)
    mouseNoSnap: false, // Snap off (FEEL-7): mouse steering keeps momentum instead of snapping onto the cursor direction
    weightyTurn: false, // Turn (A/B, v0.7.0 playtest): steering turns the velocity at `Movement.weightyTurnDegPerSecond`, an arc, instead of snapping onto the new direction (read live every step)
    motes: true, // Motes: specks that fill the whole cave and stay in it until the orb collects them (`MoteLayer`; read live every frame)
    moteWaves: true, // Waves (play-test): sonar waves stir the motes (`MoteWaves`; read as each wave starts)
    moteWavesStrong: false, // Waves (play-test): ... with `MotesConfig.waves.strongScale` times the kick
    moteWavesSwirl: false, // Push off (play-test): ... and curl them on the spot instead of throwing them outward
});
