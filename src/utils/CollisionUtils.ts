import { Segment } from "./types";
  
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