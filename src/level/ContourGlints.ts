// Pure (no PIXI / Planck / DOM): where the contour drips glint (#154, JUICE-10) and which of them a LIDAR pulse front
// has reached. `MicroLife` plays the effect; the line-of-sight test is the caller's.

import type { ContourLoop } from '../utils/CaveContourUtils';
import type { PulseFront } from '../lidar/PulseFront';

/**
 * Rock outcrop tips: the midpoints of the contour's rounded corners that bulge into the open air (an arc whose centre
 * is on the rock side: the wall is on the right of travel, y down), pushed `offset` meters off the rock. Thinned in
 * loop order so no two lie closer than `spacing` meters. Returns [x0, y0, x1, y1, ...].
 */
export function outcropCorners(loops: readonly ContourLoop[], spacing: number, offset: number): Float64Array {
    const kept: number[] = [];
    const cells = new Map<string, number[]>(); // kept indices by `spacing` cell
    const cellOf = (x: number, y: number) => `${Math.floor(x / spacing)},${Math.floor(y / spacing)}`;
    const tooClose = (x: number, y: number): boolean => {
        const cx = Math.floor(x / spacing), cy = Math.floor(y / spacing);
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                const bucket = cells.get(`${cx + dx},${cy + dy}`);
                if (!bucket) continue;
                for (const i of bucket) if (Math.hypot(kept[i] - x, kept[i + 1] - y) < spacing) return true;
            }
        }
        return false;
    };
    for (const loop of loops) {
        for (const piece of loop.pieces) {
            if (piece.kind !== 'arc') continue;
            const { a, b, center, radius } = piece;
            // Right of travel (a to b), y down: (-dy, dx). The centre on that side means the arc turns round rock.
            const dx = b.x - a.x, dy = b.y - a.y;
            if ((center.x - a.x) * -dy + (center.y - a.y) * dx <= 0) continue;
            const mx = (a.x + b.x) / 2 - center.x, my = (a.y + b.y) / 2 - center.y;
            const len = Math.hypot(mx, my);
            if (len < 1e-9) continue;
            const x = center.x + (mx / len) * (radius + offset);
            const y = center.y + (my / len) * (radius + offset);
            if (tooClose(x, y)) continue;
            const key = cellOf(x, y);
            const bucket = cells.get(key);
            if (bucket) bucket.push(kept.length);
            else cells.set(key, [kept.length]);
            kept.push(x, y);
        }
    }
    return Float64Array.from(kept);
}

/**
 * Hands out each corner once per pulse, nearest first, as the front reaches it. A new pulse id sorts the corners
 * within `maxRadius` of its origin; every later frame only walks past the ones the front has passed.
 */
export class GlintSweep {
    private pulseId = -1;
    private order: number[] = [];
    private dist: number[] = [];
    private cursor = 0;

    constructor(private readonly corners: Float64Array, private readonly maxRadius: number) {}

    /**
     * Corners (index of the x in `corners`) the front reached since the last call, appended to `out`, nearest first;
     * `distOut` gets each one's distance from the origin (meters). Returns how many were added.
     */
    reached(front: Readonly<PulseFront>, out: number[], distOut: number[]): number {
        if (front.id !== this.pulseId) this.start(front);
        let n = 0;
        while (this.cursor < this.order.length && this.dist[this.cursor] <= front.radius) {
            out.push(this.order[this.cursor]);
            distOut.push(this.dist[this.cursor]);
            this.cursor++;
            n++;
        }
        return n;
    }

    private start(front: Readonly<PulseFront>): void {
        this.pulseId = front.id;
        this.cursor = 0;
        const c = this.corners;
        const pairs: [number, number][] = [];
        for (let i = 0; i < c.length; i += 2) {
            const d = Math.hypot(c[i] - front.originX, c[i + 1] - front.originY);
            if (d <= this.maxRadius) pairs.push([i, d]);
        }
        pairs.sort((p, q) => p[1] - q[1]);
        this.order = pairs.map(p => p[0]);
        this.dist = pairs.map(p => p[1]);
    }
}
