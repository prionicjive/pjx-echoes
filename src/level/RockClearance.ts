// Pure (no PIXI / Planck / DOM): a quick "is rock anywhere near here?" that spares most of the motes' ray casts.
import type { SpatialGrid } from '../utils/SpatialGrid';
import type { Segment } from '../utils/types';

/** Cell size, and the farthest distance worth knowing, meters. */
const CELL = 0.5;
const FAR = 1.5;
const HALF_DIAGONAL = CELL * Math.SQRT1_2;

/** Reused by every query, which returns how many of its entries count. */
const nearby: Segment[] = [];

/** A lower bound on the distance to rock, per half-meter cell, worked out the first time a cell is asked for. */
export class RockClearance {
    private readonly cells = new Map<number, number>();

    constructor(private readonly walls: SpatialGrid) {}

    /** True when no rock lies within `distance` meters of (x, y). False can also mean "too close to tell". */
    isClear(x: number, y: number, distance: number): boolean {
        const column = Math.floor(x / CELL);
        const row = Math.floor(y / CELL);
        const key = row * 65536 + column;
        let clearance = this.cells.get(key);
        if (clearance === undefined) {
            clearance = this.measure((column + 0.5) * CELL, (row + 0.5) * CELL) - HALF_DIAGONAL;
            this.cells.set(key, clearance);
        }
        return distance < clearance;
    }

    private measure(x: number, y: number): number {
        const count = this.walls.query({ minX: x - FAR, maxX: x + FAR, minY: y - FAR, maxY: y + FAR }, nearby);
        let best = FAR;
        for (let i = 0; i < count; i++) {
            const { a, b } = nearby[i];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const along = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
            best = Math.min(best, Math.hypot(x - a.x - dx * along, y - a.y - dy * along));
        }
        return best;
    }
}
