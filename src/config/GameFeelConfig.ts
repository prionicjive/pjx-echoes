import type { LightDrainTuning } from '../light/LightDrain';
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
        /**
         * The hit throws the player away from the Stalker (#255, playtest 2026-12-13: the sting read as too minimal).
         * Steering is ignored for `steerLockSeconds`, or a held key or pointer would re-aim the velocity at once.
         */
        knockback: {
            speed: 6,               // m/s, away from the Stalker's centre (the player tops out at 7)
            steerLockSeconds: 0.22,
        },
        /** The orb pops: it swells by `scale` and eases back over `seconds` (#255). */
        pop: { scale: 0.45, seconds: 0.4 },
    },

    /**
     * Critical light (#255, playtest 2026-12-13: a tester died several times thinking it was a bug): below
     * `startRadius` the whole picture drains of colour and dims toward the light going out (pure `LightDrain`,
     * `BloomCrtFilter`'s `uDrain`), and a sting adds a short kick so the drop reads at the moment of the hit.
     * A fresh light is 7 m and a sting costs 2 m, so the drain starts after two stings or a long fade.
     */
    LightDrain: {
        startRadius: 3.2,
        saturationLoss: 0.9,
        darken: 0.3,
        easeSeconds: 0.6,
        stingKick: 0.55,
        stingKickSeconds: 0.7,
    } satisfies LightDrainTuning,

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

    /**
     * Small zero-cost touches (#143). Each is judged by eye; one that does not read gets deleted, not tuned up.
     *
     * Stalker presence (JUICE-4): the CRT grain thickens as the nearest Stalker closes in (pure `StalkerPresence`),
     * through the existing `noise` uniform of `BloomCrtFilter` (no new uniform or pass). A sense of unease, not a
     * detector: capped low, and eased so it creeps rather than pops.
     */
    StalkerPresence: {
        /** No extra grain while the nearest Stalker is farther than this, meters (its sight range is 12). */
        farMeters: 10,
        /** Full extra grain at this distance or closer, meters. */
        nearMeters: 2.5,
        /** Grain amplitude added at full presence, on top of the skin's `crt.noise` (0.087). */
        maxExtraNoise: 0.03,
        /** Seconds for the eased presence to cover ~63% of the way to a new target (rises and falls alike). */
        easeSeconds: 0.9,
    },

    /**
     * Depth-band tint (JUICE-13): the player light cools a little in deeper bands (pure `DepthTint`). Each band scales
     * the light colour's red and green channels; a full 0xff channel is never touched, so masked play's
     * `HardcoreMask.lightmapPeak` normalisation holds (`configInvariants.test.ts`).
     */
    DepthTint: {
        /** From `fromDepth` on (until the next band): red and green kept at these fractions. */
        bands: [
            { fromDepth: 1, red: 1, green: 1 },
            { fromDepth: 4, red: 0.88, green: 0.96 },
            { fromDepth: 7, red: 0.76, green: 0.92 },
            { fromDepth: 10, red: 0.64, green: 0.88 },
        ],
    },

    /**
     * Gamepad haptics (JUICE-17), `Gamepad.vibrationActuator` 'dual-rumble' where the browser exposes it (2026-12:
     * Chrome / Edge desktop, Chrome for Android 159+, Safari macOS 16.4+; not Firefox, not iOS / iPad Safari). Only
     * while the pad is the device in use. Magnitudes 0..1, durations ms.
     */
    Haptics: {
        pulse: { duration: 90, strongMagnitude: 0.15, weakMagnitude: 0.5 },
        sting: { duration: 180, strongMagnitude: 0.8, weakMagnitude: 0.5 },
        torch: { duration: 140, strongMagnitude: 0.35, weakMagnitude: 0.55 },
    },

} as const;
