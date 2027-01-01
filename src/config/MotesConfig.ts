import { LidarConfig } from './LidarConfig';
import { StalkerConfig } from './StalkerConfig';

/**
 * Persistent motes, in every mode (the `?debug` Motes button turns them off): specks that fill the whole cave and stay in it.
 * Lengths in world px (`PixelsPerMeter` 16) unless noted.
 */
export const MotesConfig = Object.freeze({
    perOpenTile: 6,
    /** Farthest a mote drifts from its home on either axis. */
    drift: 5,
    /** Homes keep this far from the rock, meters: the farthest drift (diagonal) plus the mote's own size. */
    wallClearance: 0.55,
    minSize: 0.7,
    maxSize: 1.7,
    /** Peak opacity of the brightest motes, in full light. */
    alpha: 0.75,
    /** Lightmap brightness (0 to 1) where a mote starts to show, and where it shows fully. */
    litFrom: 0.02,
    litFull: 0.3,
    /** The orb draws in motes this close to its center, meters: faintly at the edge, faster near it. */
    pullReach: 2.2,
    /** ... but never farther than this share of the player's light radius, so some always stay in view. */
    pullLightShare: 0.6,
    /** Pull speed at the orb's center, meters per second (the orb itself tops out at `Config.Movement.maxSpeed` 7). */
    pullSpeed: 8,
    /** How fast a caught mote sinks to the orb's center, shrinking (seconds to cover about two thirds of the way). */
    sinkTime: 0.12,
    /** A caught mote is gone this close to the center, meters. */
    goneWithin: 0.05,
    /** The motes the moving orb pushes aside (`MoteWake`). Lengths in meters, times in seconds. */
    wake: Object.freeze({
        /** Slower than this the orb pushes nothing, m/s. */
        minSpeed: 0.5,
        /** How long the push takes to follow the orb's speed. */
        smoothing: 0.1,
        /** The push starts at this share of the pull's reach, is full at the reach, and is gone `width` past it. */
        from: 0.5,
        width: 1.8,
        /** Speed given to a mote as a share of the orb's: away from it (straight ahead of it; half that beside it), and along its way. */
        awayShare: 0.18,
        alongShare: 0.16,
        /** How long a mote takes to pick up that speed, and to lose it again. */
        pickUp: 0.15,
        coast: 1.8,
        /** Sharpest turn of a coasting mote, radians per second. */
        curl: 2,
    }),
    /**
     * What a passing sonar wave does to the motes (`MoteWaves`): the front throws them outward, then the air behind it sweeps
     * them along and batters them about until the wave is over. They ricochet off rock, and come to rest wherever they end up.
     */
    waves: Object.freeze({
        /**
         * Per wave: the front throws motes at `push` m/s next to its origin and half that far out, fading over the last
         * quarter of `reach` (meters), and runs at `speed` m/s. The air behind it blows for `blow` seconds.
         */
        lidar: Object.freeze({ push: 12.6, reach: LidarConfig.maxRadius, speed: LidarConfig.expansionSpeed, blow: LidarConfig.maxRadius / LidarConfig.expansionSpeed, glows: false, lights: true }),
        stalkerDeath: Object.freeze({ push: 16, reach: StalkerConfig.deathReveal.radius, speed: StalkerConfig.deathReveal.speed, blow: 1.2, glows: true, lights: false }),
        ascension: Object.freeze({ push: 16, reach: 12, speed: 12, blow: 1.8, glows: false, lights: false }),
        /** No mote goes faster than this share of the front, or it would outrun it and be thrown twice. */
        maxFrontShare: 0.85,
        /** Throws go this far to either side of straight away from the origin, radians. */
        spread: 0.3,
        /** How fast a thrown mote slows to the speed of the air, seconds. */
        coast: 0.25,
        /** The air behind the front sweeps motes along with it, each this far behind it (meters), and lets go of them between `carryTo` of its reach and all of it. */
        lag: Object.freeze({ min: 0.3, max: 3 }),
        carryTo: 0.75,
        /** Share of the motes that turbulence kicks back instead, so cleared air is never quite empty, and how far they get from where they were placed, meters. */
        scattered: 0.1,
        leash: 3,
        /** ... with eddies that swing each mote round at `eddy` m/s, `eddyTurn` radians per second. */
        eddy: 6,
        eddyTurn: Object.freeze({ min: 4, max: 9 }),
        /** Speed a mote keeps when it ricochets off rock. */
        bounce: 0.75,
        /** Let go by the wave, a mote flies on: its speed drops fast down to about `glide` m/s, then slowly, by two thirds every `calm` seconds. */
        calm: 1.2,
        glide: 2.5,
        /** Motes are seen to fly on the screen and this close to it (meters); beyond, a wave puts them straight where they would end up. */
        viewMargin: 3,
        /** In masked play the motes a pulse throws light up in its color, gently: peak opacity, seconds until dark again, least size in px. */
        hitGlow: Object.freeze({ alpha: 0.45, seconds: 2.5, minSize: 2.5 }),
        /** Motes a glowing wave has passed shine by themselves, also in the dark: peak opacity, color, seconds to fade, and their least size in px (they are few and red reads dark). */
        glow: Object.freeze({ alpha: 1, color: 0xff2050, seconds: 1.2, minSize: 3 }),
    }),
});
