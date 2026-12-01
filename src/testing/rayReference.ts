// Object-returning reference helpers over CollisionUtils.raySegmentT. Production code uses the scalar
// raySegmentT directly (allocation-free); these exist for tests, parity checks and the raycast benchmark.
import { CollisionUtils } from '../utils/CollisionUtils';
import type { Point, Segment } from '../utils/types';

/**
 * Object-returning convenience wrapper over raySegmentT (tests, one-off queries).
 * @returns The intersection point and distance along the ray, or null if no intersection.
 */
export function getRaySegmentIntersection(
    ray: { start: Point, direction: Point },
    seg: Segment,
    maxDistance: number = Infinity
) {
    const t = CollisionUtils.raySegmentT(
        ray.start.x, ray.start.y, ray.direction.x, ray.direction.y,
        seg.a.x, seg.a.y, seg.b.x, seg.b.y, maxDistance
    );
    if (t < 0) return null;
    return { point: { x: ray.start.x + ray.direction.x * t, y: ray.start.y + ray.direction.y * t }, distance: t };
}

/**
 * Finds the closest intersection between a ray and a set of segments, capped at `maxDistance`
 * (if nothing is hit the point is the ray's endpoint at `maxDistance`).
 */
export function findClosestIntersection(
    ray: { start: Point, direction: Point },
    segments: Segment[],
    maxDistance: number
): { point: Point, distance: number } {
    let closest = maxDistance;
    for (const seg of segments) {
        const t = CollisionUtils.raySegmentT(
            ray.start.x, ray.start.y, ray.direction.x, ray.direction.y,
            seg.a.x, seg.a.y, seg.b.x, seg.b.y, closest
        );
        if (t >= 0) closest = t;
    }
    return {
        point: { x: ray.start.x + ray.direction.x * closest, y: ray.start.y + ray.direction.y * closest },
        distance: closest
    };
}

/**
 * Brute-force closest hit over every segment (reference for `SpatialGrid.raycast`): same `raySegmentT`
 * test and the same contract, so `t` must match bit for bit and exact ties go to the lowest index.
 * @returns `{ t, index }`, or null when nothing is hit within `maxT`.
 */
export function bruteForceRaycast(
    ox: number, oy: number, dx: number, dy: number, maxT: number, segments: Segment[],
): { t: number; index: number } | null {
    let bestT = maxT, bestIndex = -1;
    segments.forEach((s, i) => {
        const t = CollisionUtils.raySegmentT(ox, oy, dx, dy, s.a.x, s.a.y, s.b.x, s.b.y, bestT);
        if (t >= 0 && (bestIndex < 0 || t < bestT)) { bestT = t; bestIndex = i; } // index order: first wins ties
    });
    return bestIndex < 0 ? null : { t: bestT, index: bestIndex };
}

/**
 * Tests whether a point lies inside a polygon using the ray-casting algorithm.
 * @param point The point to test (world meters).
 * @param polygon Ordered array of polygon vertices (world meters).
 */
export function isPointInPolygon(point: Point, polygon: Point[]): boolean {
    const n = polygon.length;
    if (n < 3) return false;
    let inside = false;
    const px = point.x;
    const py = point.y;
    for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = polygon[i].x, yi = polygon[i].y;
        const xj = polygon[j].x, yj = polygon[j].y;
        if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) {
            inside = !inside;
        }
    }
    return inside;
}
