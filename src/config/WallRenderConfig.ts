/** Rounded cave wall renderer (see level/CaveWallRenderer.ts). Static vector geometry, built once per level. */
export const WallRenderConfig = {
    /** Solid rock fill, drawn above the lightmap so it clips light at the contour. Pure black keeps unlit areas #000. */
    fillColor: 0x000000,
    /** Fill extends this many meters past the map so the camera never sees past the rock (it is one quad). */
    outerMargin: 256,
    /** Rim stroke along the true line/arc pieces. Hidden until toggled with the `?debug` Wall Rim button (`DebugFlags.showWallRim`). */
    rimColor: 0x039bdf,
    rimAlpha: 1,
    rimWidthPx: 2,
};
