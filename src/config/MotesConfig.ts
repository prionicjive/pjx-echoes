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
});
