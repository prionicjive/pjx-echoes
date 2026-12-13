// Depth-band tint for the player light (#143, JUICE-13). Pure: the light cools a little in deeper bands by scaling
// its red and green channels. A channel at 0xff is never touched, so a light that keeps a full channel through its
// colour tween still does (masked play normalises the lightmap by it: `HardcoreMask.lightmapPeak`).

export interface DepthTintBand {
    /** First depth of this band (it lasts until the next band's `fromDepth`). */
    fromDepth: number;
    /** Red channel kept at this fraction (1 = unchanged). */
    red: number;
    /** Green channel kept at this fraction. */
    green: number;
}

/** The band for `depth` (null in practice rooms, which keep the plain colour): the last band whose `fromDepth` <= depth. */
export function bandForDepth(depth: number | null, bands: readonly DepthTintBand[]): DepthTintBand | null {
    if (depth === null) return null;
    let found: DepthTintBand | null = null;
    for (const band of bands) if (depth >= band.fromDepth) found = band;
    return found;
}

/** `color` (0xRRGGBB) with the band's red and green scale; full 0xff channels and blue stay as they are. */
export function tintForBand(color: number, band: DepthTintBand | null): number {
    if (!band) return color;
    const scale = (c: number, f: number) => (c === 0xff ? c : Math.round(Math.min(1, Math.max(0, f)) * c));
    const r = scale((color >> 16) & 0xff, band.red);
    const g = scale((color >> 8) & 0xff, band.green);
    return (r << 16) | (g << 8) | (color & 0xff);
}
