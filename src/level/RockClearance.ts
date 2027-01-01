// Pure (no PIXI / Planck / DOM): a quick "is rock anywhere near here?" that spares most of the motes' ray casts.
import type { SpatialGrid } from '../utils/SpatialGrid';
import type { Segment } from '../utils/types';

/** Cell size, and the farthest distance worth knowing, meters. */
const CELL = 0.25;
const FAR = 1.5;
const HALF_DIAGONAL = CELL * Math.SQRT1_2;

/** Reused by every query, which returns how many of its entries count. */
const nearby: Segment[] = [];

/** A lower bound on the distance to rock, per quarter-meter cell, worked out the first time a cell is asked for. */
export class RockClearance {
    private readonly cells: Float32Array;
    private readonly minColumn: number = 0;
    private readonly minRow: number = 0;
    private readonly columns: number = 0;

    constructor(private readonly walls: SpatialGrid) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const { a, b } of walls.segments) {
            minX = Math.min(minX, a.x, b.x);
            maxX = Math.max(maxX, a.x, b.x);
            minY = Math.min(minY, a.y, b.y);
            maxY = Math.max(maxY, a.y, b.y);
        }
        if (walls.segments.length > 0) {
            this.minColumn = Math.floor(minX / CELL);
            this.minRow = Math.floor(minY / CELL);
            this.columns = Math.floor(maxX / CELL) - this.minColumn + 1;
            this.cells = new Float32Array(this.columns * (Math.floor(maxY / CELL) - this.minRow + 1)).fill(NaN);
        } else {
            this.cells = new Float32Array(0);
        }
    }

    /** True when no rock lies within `distance` meters of (x, y). False can also mean "too close to tell". */
    isClear(x: number, y: number, distance: number): boolean {
        const column = Math.floor(x / CELL);
        const row = Math.floor(y / CELL);
        const inRow = column - this.minColumn;
        const key = (row - this.minRow) * this.columns + inRow;
        // Outside the cave's box: not worth a cell, motes are never there
        if (inRow < 0 || inRow >= this.columns || key < 0 || key >= this.cells.length) return false;
        let clearance = this.cells[key];
        if (Number.isNaN(clearance)) {
            clearance = this.measure((column + 0.5) * CELL, (row + 0.5) * CELL) - HALF_DIAGONAL;
            this.cells[key] = clearance;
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
