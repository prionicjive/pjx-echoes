// Pure helpers for skipping raycasts on lights that can't affect the visible area.

/** Visible world rectangle in meters. */
export interface ViewBounds { minX: number; maxX: number; minY: number; maxY: number }

/** Converts the camera's visible pixel rectangle (already divided by zoom) to world meters. */
export function viewBoundsFromPixels(
    left: number, top: number, right: number, bottom: number, pixelsPerMeter: number
): ViewBounds {
    return { minX: left / pixelsPerMeter, maxX: right / pixelsPerMeter, minY: top / pixelsPerMeter, maxY: bottom / pixelsPerMeter };
}

/** True if the light's bounding circle (plus `margin` meters) intersects the view rectangle. */
export function isLightInView(x: number, y: number, radius: number, view: ViewBounds, margin = 0): boolean {
    const dx = Math.max(view.minX - x, 0, x - view.maxX);
    const dy = Math.max(view.minY - y, 0, y - view.maxY);
    const r = radius + margin;
    return dx * dx + dy * dy <= r * r;
}

/**
 * True when a light's visibility polygon built at (`ax`, `ay`, `aRadius`) is still exact for (`bx`, `by`, `bRadius`):
 * the walls are static, so only an exact pose match qualifies (no tolerance; a moved light always rebuilds).
 */
export function samePolygonPose(ax: number, ay: number, aRadius: number, bx: number, by: number, bRadius: number): boolean {
    return ax === bx && ay === by && aRadius === bRadius;
}
