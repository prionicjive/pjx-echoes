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

    deathReveal: {
        /** Every wall within this distance of the death point is mapped (through rock). */
        radius: 6,
        /** Ring expansion speed, m/s. */
        speed: 12,
        ring: { from: 0.3, to: 6, grow: 0.5, fade: 0.4, alpha: 0.9, thickness: 2 } satisfies PulseRingStyle,
    },

    /**
     * Masked-play reward (#123, #204): killing the last Stalker in a cave that had any lights the cave's borders within `radius` of the player
     * from the death point in the Sentry reward's style (`MapRevealLayer`, timings from `Config.MapReveal`), in these
     * colours. The camera eases out to `HardcoreConfig.clearZoom` with it.
     */
    clearReveal: {
        /** Steady border colour: the reveal gradient's bloom red. */
        color: 0xff2050,
        /** The wider flash stroke during the wave. */
        flashColor: 0xffb8c8,
        /** Meters around the player that light up (owner play-test 2026-12-11: a sizeable area, not the whole cave). */
        radius: 20,
        /** The wave's steady speed, m/s: the same as the death reveal's (`deathReveal.speed`). */
        speed: 12,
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
