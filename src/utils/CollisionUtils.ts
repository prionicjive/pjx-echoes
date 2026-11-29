import { Point, Segment } from "./types";
  
export class CollisionUtils {
    /**
     * Allocation-free ray / segment test on scalars (hot path for lights and LIDAR).
     * `dx, dy` must be a unit vector. Returns the distance `t` along the ray, or -1 for no hit
     * (behind the ray, off the segment, beyond `maxT`, parallel, or degenerate).
     */
    static raySegmentT(
        rx: number, ry: number, dx: number, dy: number,
        ax: number, ay: number, bx: number, by: number,
        maxT: number
    ): number {
        if (dx === 0 && dy === 0) return -1;
        const sx = bx - ax;
        const sy = by - ay;
        const sMagSq = sx * sx + sy * sy;
        if (sMagSq === 0) return -1;

        const cross = dx * sy - dy * sx;
        // |cross| < 1e-10 * |s|  (ray is unit length)
        if (cross * cross < 1e-20 * sMagSq) return -1;

        const t = ((ax - rx) * sy - (ay - ry) * sx) / cross;
        if (!(t > 0 && t <= maxT)) return -1;
        const u = ((ax - rx) * dy - (ay - ry) * dx) / cross;
        return u >= 0 && u <= 1 ? t : -1;
    }

    /**
     * Object-returning convenience wrapper over raySegmentT (tests, one-off queries).
     * @returns The intersection point and distance along the ray, or null if no intersection.
     */
    static getRaySegmentIntersection(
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
    static findClosestIntersection(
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
     * Tests whether a point lies inside a polygon using the ray-casting algorithm.
     * @param point The point to test (world meters).
     * @param polygon Ordered array of polygon vertices (world meters).
     */
    static isPointInPolygon(point: Point, polygon: Point[]): boolean {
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

    static isSegmentInBounds(segment: Segment, bounds: { minX: number; maxX: number; minY: number; maxY: number }) {
        const minX = Math.min(segment.a.x, segment.b.x);
        const maxX = Math.max(segment.a.x, segment.b.x);
        const minY = Math.min(segment.a.y, segment.b.y);
        const maxY = Math.max(segment.a.y, segment.b.y);
      
        return !(
          maxX < bounds.minX ||
          minX > bounds.maxX ||
          maxY < bounds.minY ||
          minY > bounds.maxY
        );
      }
}