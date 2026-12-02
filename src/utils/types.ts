export type Point = {
    x: number;
    y: number;
}

/**
 * A wall edge in world meters. Plain points (no Planck dependency). Contour edges share their point
 * objects with `ContourGeometry` pieces and loop vertices, so the type is read-only: an in-place write
 * would move the shared vertex under physics, the wall rim and the map reveal.
 */
export type Segment = {
    readonly a: Readonly<Point>;
    readonly b: Readonly<Point>;
}
