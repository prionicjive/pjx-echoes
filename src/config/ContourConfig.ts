/** Smooth cave contour tessellation (see utils/CaveContourUtils.ts). Tune smoothness vs. segment count here. */
export const ContourConfig = {
    cornerRadius: 0.4,     // Fraction of a tile (0 = blocky, max 0.5 = full semicircle ends)
    chordsPerQuarter: 4,   // Straight chords per quarter-circle corner
};
