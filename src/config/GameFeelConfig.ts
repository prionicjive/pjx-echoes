import type { LowLightTuning } from '../light/LowLight';
import type { ParticleEffectType } from '../particles/types';

/**
 * Tunables for the restrained "game feel" juice on gates and pickups.
 * Particle burst looks (counts, colors, speeds, lifetimes) live in ParticleEffectsConfig
 * (GateDissolve / TorchBurst / StalkerBurst); this file holds durations and intensities.
 * Standalone (no Config import) so the Config barrel can include it without a cycle.
 */
export const GameFeelConfig = {
    /**
     * Gate tiles dissolve into particles tinted by their pair color (no camera shake). Each tile flares
     * (`GateFlash`) and throws sparks (`GateDissolve`), and one ring in the pair's colour sweeps out over the
     * whole group on the LIDAR layer, so it reads in masked play too (#200).
     */
    GateDissolve: {
        /** 0..1 lighten applied to the gate color so the burst reads against dark caves. */
        tintLighten: 0.35,
        /** Bursts per gate tile, each tinted with the lightened pair colour. */
        bursts: ['GateFlash', 'GateDissolve'] as readonly ParticleEffectType[],
        /** The sweep: starts at the group's centre and ends this far (m) past its farthest tile. */
        ring: { from: 0.5, grow: 0.6, fade: 0.5, alpha: 0.9, thickness: 2 },
        ringOvershoot: 2,
    },

    /** Reaching an exit (#200): bursts at the exit, in the colours of their files (exit green to aqua). */
    ExitArrival: {
        bursts: ['ExitRing', 'ExitBurst'] as readonly ParticleEffectType[],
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
     * Low-light warning (pure `LowLight`): below `threshold` meters of light (health) the player light gutters, more
     * often and deeper toward out.
     */
    LowLight: {
        threshold: 2,
        gutter: { maxDip: 0.6, radiusShare: 0.3, busyness: 0.8 },
    } satisfies LowLightTuning,

    /** Tactile micro-life (#154). Particle looks live in their files (`SentryImplosion`, `BumpSparks`, ...). */
    MicroLife: {
        /** The player orb stretches along its velocity by up to this fraction (and narrows by it), at max speed. */
        stretch: 0.05,
        /** A wall bump throws sparks at this speed into the wall or more, m/s (the bump sound starts at 1.5). */
        sparkMinImpactSpeed: 2.5,
        /** Torches: the radius breathes (organic flicker). */
        torch: {
            breathDepth: 0.07,      // Deepest radius dip (fraction)
            breathMin: 0.25,        // Seconds per swell, at least...
            breathMax: 0.9,         // ...and at most
        },
    },

} as const;
