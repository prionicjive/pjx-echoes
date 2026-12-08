import type { LowLightTuning } from '../light/LowLight';

/**
 * Tunables for the restrained "game feel" juice on gates and pickups.
 * Particle burst looks (counts, colors, speeds, lifetimes) live in ParticleEffectsConfig
 * (GateDissolve / TorchBurst / StalkerBurst); this file holds durations and intensities.
 * Standalone (no Config import) so the Config barrel can include it without a cycle.
 */
export const GameFeelConfig = {
    /** Gate tiles dissolve into particles tinted by their pair color (no camera shake). */
    GateDissolve: {
        /** 0..1 lighten applied to the gate color so the burst reads against dark caves. */
        tintLighten: 0.35,
    },

    /** Torch pickup: light radius overshoots the new target, then eases back. */
    TorchPulse: {
        overshoot: 0.15,        // Fraction above the target radius at the peak
        riseDuration: 0.22,     // Seconds to reach the peak
        settleDuration: 0.55,   // Seconds to ease back to the target
    },

    /** A Stalker's touch (negative hit): camera micro-shake + brief light stutter. */
    Sting: {
        shake: {
            enabled: true,          // Also skipped when the OS asks for reduced motion
            amplitudePx: 9,         // Screen pixels at the start of the shake: a sharp jerk, not a rumble
            durationSeconds: 0.2,
            frequencyHz: 20,        // ~3 frames per cycle at 60fps; much higher aliases into near-nothing
            decayPower: 1.5,        // Envelope = (1 - t)^decayPower
        },
        flicker: {
            duration: 0.3,          // Total seconds of the stutter
            radiusDip: 0.85,        // Deepest radius multiplier
            alphaDip: 0.45,         // Deepest alpha multiplier
        },
    },

    /**
     * Low-light warning (pure `LowLight`): below `threshold` meters of light (health) the player light gutters and the
     * screen edges pulse (the HUD's vignette, `Config.Hud.lowLightColor`), stronger and quicker toward out. Below about
     * 1.5 m the light hides behind the player's own glow, so the edges carry the warning.
     */
    LowLight: {
        threshold: 2,
        gutter: { maxDip: 0.6, radiusShare: 0.3, busyness: 0.8 },
        pulse: { minHz: 0.6, maxHz: 1.6, maxAlpha: 0.55 },
    } satisfies LowLightTuning,

} as const;
