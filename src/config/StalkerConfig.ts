// Stalker tuning (pure: no PIXI imports, so the pure `StalkerBrain` can read it). Meters, seconds, m/s.
// Look and body: `src/config/entities/stalker.json` (#191, via `EntitiesConfig.Stalker`); placement counts in `DepthScalingConfig`.
import { EntityLooks } from './EntityLooks';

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

function stalkerBodyRadius(): number {
    const [shape] = EntityLooks.Stalker.body.shapes;
    if (shape?.shape !== 'circle') throw new Error('stalker.json: the Stalker body is one circle (its LIDAR hit test is a disc)');
    return shape.radius;
}

export const StalkerConfig = {
    /** Crimson: pure red sat too close to the retired Ember skin's light (skin ΔE test); kept clear of warm skins for #179. */
    color: EntityLooks.Stalker.sprite.color, // stalker.json
    /** Sprite tint while stunned by a LIDAR hit. */
    stunTint: 0xffffff,
    /** Body radius, meters: stalker.json's circle (LIDAR hit disc; the Void sprite is drawn larger than the body). */
    radius: stalkerBodyRadius(),
    /** LIDAR pulses it takes to die. */
    hp: 3,
    /** Steering acceleration cap, m/s². */
    maxAccel: 12,

    /** Base speeds, m/s (the player tops out at `Config.Movement.maxSpeed` 7). */
    speed: {
        hunt: 3.5,
        wander: 1.2,
        retreat: 3.0,
    },
    /**
     * Multiplies the hunt and wander speeds, never the retreat after a sting (#206, owner play-test 2026-12-11:
     * "could move slightly faster"; owner pick 2026-12-12: hunt at 5 m/s): hunt 3.5 → 5.0 m/s, wander 1.2 → 1.71,
     * still under the player's 7. The `?debug` Stalker speed button plays 1 (the old speed) for an A/B.
     */
    pursuitSpeedScale: 5 / 3.5,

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

    /**
     * The ominous glow (#122): an additive halo under the body that breathes. It is not a light (lights would light
     * the walls and spend the light budget; the Stalker stays a dark hunter). Faint while it wanders, brighter and
     * quicker once it hunts, so the glow also tells the player it noticed them. Driven by the pure `StalkerGlow`.
     */
    glow: {
        /** Halo diameter, meters (the body is 0.7 m). */
        size: 3.6,
        /**
         * Additive tint: a shade lighter than the body's crimson (`color`, lightness exactly 0.5) so the heart of the
         * halo crosses the bloom threshold (lightness > 0.5) near a hunting breath's peak and the bloom bleeds red.
         */
        color: 0xff2050,
        /** Breaths per second while calm; `hunt.tempo` multiplies it. */
        breathHz: 0.4,
        /** Halo alpha range while it idles, wanders or backs off. */
        calm: { min: 0.18, max: 0.42, tempo: 1 },
        /** Halo alpha range while it hunts or searches. */
        hunt: { min: 0.6, max: 1, tempo: 1.8 },
        /** Halo alpha while stunned (the body flashes white too). */
        stunned: 1,
        /** Halo scale swell at the top of a breath (1.08 = 8% larger). */
        swell: 1.08,
        /** Seconds for the alpha range to ease to a new mode's. */
        ease: 0.35,
    },

    /** A LIDAR hit. `ring` is drawn only on the killing hit now (with the death ring); a plain hit sprays `StalkerHitBurst`. */
    lidarHit: {
        stunSeconds: 0.6,
        /** Speed it is knocked away from the pulse origin at. */
        knockbackSpeed: 6,
        ring: { from: 0.3, to: 1.4, grow: 0.25, fade: 0.35, alpha: 0.9, thickness: 2 } satisfies PulseRingStyle,
    },

    /**
     * The look of the Stalker's LIDAR-style reveals (#123): its bloom red at the centre, fading to a dim blood red at
     * the reveal's radius. The start colour is the glow's (`glow.color`), bright enough to bloom.
     */
    revealGradient: {
        start: { color: 0xff2050, alpha: 1 },
        end: { color: 0x6a0020, alpha: 0.3 },
    },

    /**
     * How a LIDAR hit reads (#184; curves in the pure `StalkerFx`). The body punches out and stutters white, the
     * halo stutters through the stun and stays dimmer and glitchier for every HP lost, crimson sparks fly away from
     * the pulse (`StalkerHitSparks`) and an unmasked afterimage (the LIDAR's snapshot of it) swells and fades where
     * it was hit, so the hit reads outside the player's light too.
     */
    hitFx: {
        /** Sprite scale kick at the hit, easing back to 1 over `seconds`. */
        punch: { scale: 1.35, seconds: 0.22 },
        /** The halo flares out at the hit and settles back (round 2: hits felt light). */
        haloPunch: { scale: 1.9, seconds: 0.35 },
        /**
         * Round 3 (owner: "a glitch shake, distorted by the attack"): the body jumps, stretches and splits red / cyan
         * on fast cuts after a hit, then a wounded Stalker keeps ticking now and then (`hitGlitch`, `woundGlitch`).
         */
        glitch: {
            seconds: 0.75, hz: 22, offset: 0.45, stretch: 0.45, split: 0.45, cleanShare: 0.2, slices: 6, sliceShift: 0.7,
            tic: { hz: 7, chancePerWound: 0.07, strength: 0.45 },
        },
        /** An unmasked core flash at the hit, smaller and quicker than the death's. */
        flash: { seconds: 0.24, size: 3.4, alpha: 0.95, color: 0xff7090 },
        /** Round 4: the white flash is only this long (it drowned the glitch out); the glitch carries the hit. */
        flashSeconds: 0.06,
        /** Body tint and halo flicker through the stun: `hz` cuts a second, the halo dips by `depth` on an off cut. */
        stutter: { hz: 18, depth: 0.8 },
        /** Wounded halo: each HP lost dims it by `dim`, and on `dropHz` cuts a second it may drop out by `dropDepth`. */
        wound: { dim: 0.22, dropHz: 9, dropChancePerWound: 0.12, dropDepth: 0.7 },
        /** The afterimage: the body's silhouette at the hit point, in the halo's colour, growing as it fades. */
        afterimage: { seconds: 0.55, alpha: 1, growTo: 2, color: 0xff2050 },
    },

    /**
     * How a kill reads (#184; curves in the pure `StalkerFx`). An anticipation beat first: the body is gone at once
     * (no sting can land) but an unmasked husk collapses inward, turning white-hot, while its halo inhales. Then the
     * burst lands with the death sound, the rings and the red wall reveal: a core flash, shards thrown away from the
     * pulse (`StalkerShards`), the old spray (`StalkerBurst`), drifting embers (`StalkerEmbers`) and a scorch that
     * glows on the floor (masked: only in the light) and fades.
     */
    deathFx: {
        /** The collapse before the burst, seconds; the husk shrinks to `collapseScale` of its size. */
        collapseSeconds: 0.18,
        collapseScale: 0.25,
        /** The husk's halo: from `from` to `to` of the glow size, alpha rising to 1 (an inhale). */
        inhale: { from: 1, to: 0.45 },
        /** Additive core flash at the burst: grows to `size` meters across while it fades. */
        flash: { seconds: 0.32, size: 6, alpha: 1, color: 0xffc0cc },
        /** A dim glow left on the floor (masked), fading out. */
        scorch: { seconds: 4, size: 2.4, alpha: 0.55, color: 0xb0001e },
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
