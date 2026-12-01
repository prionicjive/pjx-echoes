export type Point = {
    x: number;
    y: number;
}

/**
 * A wall edge in world meters. Plain points (no Planck dependency); contour edges share their point
 * objects with `ContourGeometry` pieces and loop vertices, so treat segments as read-only.
 */
export type Segment = {
    a: Point;
    b: Point;
}
