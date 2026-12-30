// Pure (no PIXI / Planck / DOM): a cave's motes as the orb draws them in and collects them. Meters and seconds.
import { MotesConfig } from '../config/MotesConfig';
import { MoteWake } from './MoteWake';
import type { GridRayHit, SpatialGrid } from '../utils/SpatialGrid';

/** Where collected motes go: far off every screen, so they never draw and are never in reach. */
const GONE = -1e6;

/** Air slower than this moves nothing, m/s. */
const STILL = 0.04;
/** Stirred motes keep this far from the rock ahead of them, meters. */
const WALL_GAP = 0.2;

/** A mote inside the orb: it moves with the orb while it sinks to the center. */
interface Caught { index: number; dx: number; dy: number }

/** How far the orb draws in motes with `light` meters of light. */
export function moteReach(light: number): number {
    return Math.min(MotesConfig.pullReach, light * MotesConfig.pullLightShare);
}

export class MoteField {
    readonly total: number;
    private caught: Caught[] = [];
    private _collected = 0;
    private readonly hit: GridRayHit = { t: 0, index: 0 };
    private readonly wake = new MoteWake();
    private readonly air = { x: 0, y: 0 };

    /**
     * @param positions `[x, y, ...]` (`scatterMotes`), changed in place, so the renderer can upload the same array.
     * @param orbRadius motes this close to the orb's center are caught.
     */
    constructor(readonly positions: Float32Array, private readonly walls: SpatialGrid, private readonly orbRadius: number) {
        this.total = positions.length / 2;
    }

    /** Motes caught so far, including those still sinking into the orb. */
    get collected(): number {
        return this._collected;
    }

    /**
     * One frame with the orb at (x, y), drawing in motes within `reach`. At reach 0, only caught motes go on, sinking in.
     * @returns whether any mote moved. The scan over every mote is a plain distance test, cheaper than keeping
     * moving motes sorted into cells.
     */
    update(dt: number, x: number, y: number, reach: number): boolean {
        let moved = this.sinkCaught(dt, x, y);
        if (reach <= 0) return moved;
        const { positions, orbRadius } = this;
        for (let i = 0; i < positions.length; i += 2) {
            const dx = positions[i] - x;
            const dy = positions[i + 1] - y;
            const distanceSq = dx * dx + dy * dy;
            if (distanceSq >= reach * reach || this.isCaught(i)) continue;
            const distance = Math.sqrt(distanceSq);
            if (distance <= orbRadius) {
                this.caught.push({ index: i, dx, dy });
                this._collected++;
                moved = true;
                continue;
            }
            // Never through rock: a mote around a corner stays until the orb sees it
            if (this.walls.raycast(x, y, dx / distance, dy / distance, distance, this.hit)) continue;
            const strength = (1 - distanceSq / (reach * reach)) ** 2;
            const keep = 1 - Math.min(MotesConfig.pullSpeed * strength * dt, distance) / distance;
            positions[i] = x + dx * keep;
            positions[i + 1] = y + dy * keep;
            moved = true;
        }
        return moved;
    }

    /** One frame of the air the orb at (x, y) stirs. Call before `update`. @returns whether any mote moved. */
    stir(dt: number, x: number, y: number): boolean {
        const { positions, wake, air } = this;
        wake.update(dt, x, y);
        if (!wake.active) return false;
        const { minX, maxX, minY, maxY } = wake.bounds;
        let moved = false;
        for (let i = 0; i < positions.length; i += 2) {
            const px = positions[i];
            const py = positions[i + 1];
            if (px < minX || px > maxX || py < minY || py > maxY) continue;
            wake.velocityAt(px, py, air);
            const speed = Math.hypot(air.x, air.y);
            if (speed < STILL) continue;
            const step = speed * dt;
            // Stops short of the rock instead of sliding along it
            if (this.walls.raycast(px, py, air.x / speed, air.y / speed, step + WALL_GAP, this.hit)) continue;
            positions[i] = px + air.x * dt;
            positions[i + 1] = py + air.y * dt;
            moved = true;
        }
        return moved;
    }

    private sinkCaught(dt: number, x: number, y: number): boolean {
        if (this.caught.length === 0) return false;
        const keep = Math.exp(-dt / MotesConfig.sinkTime);
        this.caught = this.caught.filter(mote => {
            mote.dx *= keep;
            mote.dy *= keep;
            const gone = Math.hypot(mote.dx, mote.dy) < MotesConfig.goneWithin;
            this.positions[mote.index] = gone ? GONE : x + mote.dx;
            this.positions[mote.index + 1] = gone ? GONE : y + mote.dy;
            return !gone;
        });
        return true;
    }

    private isCaught(index: number): boolean {
        return this.caught.some(mote => mote.index === index);
    }
}
