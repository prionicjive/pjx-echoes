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
     * What a passing sonar wave does to the motes (`MoteWaves`), in one of two styles (`?debug` Push button). `push`: it
     * throws them outward, they ricochet off the rock, slow down and drift back home. `swirl`: a small kick into a tight curl.
     */
    waves: Object.freeze({
        /** Per wave: `push` / `swirl` = m/s given to a mote next to its origin, fading to nothing at `reach` meters; the front runs at `speed` m/s. */
        lidar: Object.freeze({ push: 7, swirl: 1.6, reach: 12, speed: LidarConfig.expansionSpeed, glows: false }),
        stalkerDeath: Object.freeze({ push: 9, swirl: 2.8, reach: StalkerConfig.deathReveal.radius, speed: StalkerConfig.deathReveal.speed, glows: true }),
        ascension: Object.freeze({ push: 9, swirl: 3.2, reach: 10, speed: 12, glows: false }),
        /** No mote goes faster than this share of the front, or it would outrun it and be thrown twice. */
        maxFrontShare: 0.85,
        /**
         * `spread`: throws go this far to either side of straight away from the origin, radians. `curl`: turn rate of a freshly
         * thrown mote, radians per second, either way round. `coast`: how fast it slows, `calm`: how long it stays stirred (seconds).
         */
        push: Object.freeze({ spread: 0.3, curl: 0.8, coast: 0.6, calm: 1.5 }),
        swirl: Object.freeze({ spread: 1, curl: 7, coast: 0.9, calm: 0.9 }),
        /** Speed a mote keeps when it ricochets off rock. */
        bounce: 0.75,
        /** A pushed mote heads home again once it has slowed: seconds to cover about two thirds of the way. */
        homeTime: 1,
        /** Kick scale of the `?debug` Waves button's "strong". */
        strongScale: 1.8,
        /** Motes a glowing wave has passed shine by themselves, also in the dark: peak opacity, color, seconds to fade, and their least size in px (they are few and red reads dark). */
        glow: Object.freeze({ alpha: 1, color: 0xff2050, seconds: 1.2, minSize: 3 }),
    }),
});
