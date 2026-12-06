// Stalker tuning (pure: no PIXI imports, so the pure `StalkerBrain` can read it). Meters, seconds, m/s.
// Look/body presets live in `EntitiesConfig.Stalker`; placement counts in `DepthScalingConfig`.

/** A fading ring drawn on the LIDAR layer (circle traced as chords; radius grows from `from` to `to` meters). */
export interface PulseRingStyle {
    from: number;
    to: number;
    /** Seconds to grow from `from` to `to` (the ring holds full alpha meanwhile). */
    grow: number;
    /** Seconds to fade out after growing. */
    fade: number;
    alpha: number;
    /** Stroke width, px. */
    thickness: number;
}

export const StalkerConfig = {
    /** Crimson: pure red sits too close to the Ember skin's light (skin ΔE test). */
    color: 0xff0040,
    /** Sprite tint while stunned by a LIDAR hit. */
    stunTint: 0xffffff,
    radius: 0.35,
    /** LIDAR pulses it takes to die. */
    hp: 3,
    linearDamping: 1.5,
    /** Steering acceleration cap, m/s². */
    maxAccel: 12,

    speed: {
        hunt: 3.5,
        wander: 1.2,
        retreat: 3.0,
    },

    senses: {
        /** Sees the player in a clear line within this range. */
        sightRange: 12,
        /** Hears a LIDAR pulse fired within this range (it hunts the pulse's origin). */
        hearRange: 20,
        /** Seconds without seeing or hearing the player before it gives up and goes idle. */
        giveUpSeconds: 6,
        /** Counts as arrived at a target within this distance. */
        arriveRadius: 0.6,
    },

    wander: {
        /** Idle wander targets are picked within this many tiles (0 = it holds still). */
        radiusTiles: 5,
        retargetSeconds: 5,
    },

    touch: {
        /** After stinging the player it backs off this long (one touch, one sting). */
        retreatSeconds: 1.5,
    },

    lidarHit: {
        stunSeconds: 0.6,
        /** Speed it is knocked away from the pulse origin at. */
        knockbackSpeed: 6,
        ring: { from: 0.3, to: 1.4, grow: 0.25, fade: 0.35, alpha: 0.9, thickness: 2 } satisfies PulseRingStyle,
    },

    deathReveal: {
        /** Every wall within this distance of the death point is mapped (through rock). */
        radius: 6,
        /** Ring expansion speed, m/s. */
        speed: 12,
        ring: { from: 0.3, to: 6, grow: 0.5, fade: 0.4, alpha: 0.9, thickness: 2 } satisfies PulseRingStyle,
    },

    nav: {
        /** Path tiles looked ahead for a clear straight line. */
        lookAheadTiles: 4,
        /** Distance fields cached (shared by every Stalker). */
        cacheSize: 4,
        /** Side-ray half-width for clear-line checks against the rounded walls. */
        clearance: 0.3,
        /** Seconds of near-zero speed while trying to move before it counts as stuck (look-ahead drops to 1). */
        stuckSeconds: 0.5,
    },
};

export type StalkerTuning = typeof StalkerConfig;
