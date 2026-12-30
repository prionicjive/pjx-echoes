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
    /** The air the moving orb stirs (`MoteWake`). Lengths in meters, times in seconds. */
    wake: Object.freeze({
        /** Slower than this the orb stirs nothing, m/s. */
        minSpeed: 0.5,
        /** How long the air takes to pick up the orb's speed. */
        smoothing: 0.1,
        /** Air right at the orb moves at this share of its speed; the push fades and turns back over `pushSize`. */
        pushShare: 0.45,
        pushSize: 2,
        /** One swirl per this much path, on alternate sides, this far off it. */
        swirlSpacing: 2.2,
        swirlOffset: 2,
        /** Where a swirl turns fastest, from its center, and its top speed there as a share of the orb's. */
        swirlSize: 1.4,
        swirlShare: 0.5,
        swirlLife: 3,
    }),
});
