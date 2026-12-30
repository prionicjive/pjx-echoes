/**
 * Persistent motes (`?debug` Motes button only, off in normal play): specks that fill the whole cave and stay in it.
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
    /** How fast a caught mote sinks to the orb's center, shrinking (seconds to cover about two thirds of the way). */
    sinkTime: 0.12,
    /** A caught mote is gone this close to the center, meters. */
    goneWithin: 0.05,
});

export interface MotePull {
    /** The orb draws in motes this close to its center, meters: faintly at the edge, faster near it. */
    readonly reach: number;
    /** Speed at the orb's center, meters per second (the orb itself tops out at `Config.Movement.maxSpeed` 7). */
    readonly speed: number;
}

/** The strengths the `?debug` Pull button cycles through, weakest first. */
export const MOTE_PULLS = Object.freeze({
    firm: { reach: 1.8, speed: 4 },
    strong: { reach: 2.4, speed: 8 },
    fierce: { reach: 3, speed: 12 },
}) satisfies Record<string, MotePull>;

export type MotePullName = keyof typeof MOTE_PULLS;
export const MOTE_PULL_NAMES = Object.keys(MOTE_PULLS) as MotePullName[];
export const DEFAULT_MOTE_PULL: MotePullName = 'strong';
