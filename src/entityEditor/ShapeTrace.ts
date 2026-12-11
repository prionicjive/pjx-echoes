// Entity editor (#191): pure geometry for tracing a collision polygon from a sprite's pixels. No PIXI.
import type { Vec } from '../config/EntityLook';

/** Convex hull (Andrew's monotone chain), counter-clockwise in y-up maths, no collinear points. */
export function convexHull(points: readonly Vec[]): Vec[] {
    const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (pts.length < 3) return pts;
    const cross = (o: Vec, a: Vec, b: Vec) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower: Vec[] = [];
    for (const p of pts) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
        lower.push(p);
    }
    const upper: Vec[] = [];
    for (let i = pts.length - 1; i >= 0; i--) {
        const p = pts[i];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
        upper.push(p);
    }
    upper.pop();
    lower.pop();
    return lower.concat(upper);
}

const triArea = (a: Vec, b: Vec, c: Vec) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;

/**
 * Drops hull points one at a time, each time the one whose removal loses the least area, until `maxPoints` remain.
 * The result stays convex and inside the hull.
 */
export function simplifyHull(hull: readonly Vec[], maxPoints: number): Vec[] {
    const out = [...hull];
    while (out.length > Math.max(3, maxPoints)) {
        let best = 0, bestArea = Infinity;
        for (let i = 0; i < out.length; i++) {
            const area = triArea(out[(i - 1 + out.length) % out.length], out[i], out[(i + 1) % out.length]);
            if (area < bestArea) { bestArea = area; best = i; }
        }
        out.splice(best, 1);
    }
    return out;
}

/**
 * A convex outline of a sprite's visible pixels in meters around its center. `alpha` is row-major (`width` x
 * `height`, 0-255); pixels at or above `threshold` count. Each solid pixel contributes its four corners, so the
 * outline wraps the pixels rather than their centers. Returns [] when nothing is solid.
 */
export function traceSpriteHull(
    alpha: ArrayLike<number>, width: number, height: number,
    size: { width: number; height: number }, maxPoints: number, threshold = 32,
): Vec[] {
    const corners: Vec[] = [];
    for (let y = 0; y < height; y++) {
        // Only the leftmost and rightmost solid pixels of a row can reach the hull
        let first = -1, last = -1;
        for (let x = 0; x < width; x++) {
            if (alpha[y * width + x] >= threshold) {
                if (first < 0) first = x;
                last = x;
            }
        }
        if (first < 0) continue;
        corners.push([first, y], [first, y + 1], [last + 1, y], [last + 1, y + 1]);
    }
    if (corners.length === 0) return [];
    const sx = size.width / width, sy = size.height / height;
    const round = (v: number) => Math.round(v * 1000) / 1000;
    return simplifyHull(convexHull(corners), maxPoints)
        .map(([x, y]): Vec => [round(x * sx - size.width / 2), round(y * sy - size.height / 2)]);
}
