// Sentry-collection reward: collect enough Sentries in a cave and its wall borders (only the
// glowing outline, no tiles) stay lit for the rest of that depth. See MapRevealLayer / SentryReward.
export const MapRevealConfig = {
    // The Sentry target is depth-driven: see `sentryTarget` in DepthScalingConfig (ProcGenLevelsConfig.ts).
    // SentryReward clamps it per cave to the Sentries that actually spawned.

    /** Border color (matches the Sentry tint, Config.Sentry.color) */
    color: 0xBB32FF,
    /** Steady border stroke width (px, in world space so it scales with zoom) */
    thickness: 3,
    /** Resting border alpha once the pulse has settled */
    steadyAlpha: 0.55,

    // Pulse
    /** Wider additive stroke that flashes during the reveal */
    flashThickness: 7,
    flashColor: 0xE6B8FF,
    flashAlpha: 0.9,
    /** Seconds for the circular wave to expand from the player to cover the whole cave */
    waveDuration: 1.4,
    /** Seconds for the flash to fade out after the wave has finished */
    flashFadeDuration: 0.9,
    /** Seconds for the steady layer to fade up to steadyAlpha */
    settleDuration: 1.2,

    /** Synthesized fallback chime (used until public/audio/sfx/mapReveal.mp3 loads) */
    chime: {
        notesHz: [659.25, 830.61, 987.77], // E5, G#5, B5 (E major arpeggio)
        noteSpacingSeconds: 0.12,
        noteDurationSeconds: 0.9,
        volume: 0.22,
    },
} as const;
