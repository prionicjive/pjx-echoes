// Pure (no PIXI / Planck / DOM): a cave's motes as the orb draws them in and collects them. Meters and seconds.
import { MotesConfig } from '../config/MotesConfig';
import { MoteWake } from './MoteWake';
import type { MoteWaveKind } from './MoteWaves';
import type { GridRayHit, QueryBounds, SpatialGrid } from '../utils/SpatialGrid';

/** Where collected motes go: far off every screen, so they never draw and are never in reach. */
const GONE = -1e6;
const EVERYWHERE: Readonly<QueryBounds> = { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };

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
    private readonly wake: MoteWake;

    /**
     * @param positions `[x, y, ...]` (`scatterMotes`), changed in place, so the renderer can upload the same array.
     * @param orbRadius motes this close to the orb's center are caught.
     */
    constructor(readonly positions: Float32Array, private readonly walls: SpatialGrid, private readonly orbRadius: number) {
        this.total = positions.length / 2;
        this.wake = new MoteWake(positions, walls);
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
        const { near, nearCount } = this.wake;
        for (let n = 0; n < nearCount; n++) {
            const i = near[n];
            const dx = positions[i] - x;
            const dy = positions[i + 1] - y;
            const distanceSq = dx * dx + dy * dy;
            if (distanceSq >= reach * reach || this.isCaught(i)) continue;
            const distance = Math.sqrt(distanceSq);
            if (distance <= orbRadius) {
                this.wake.stop(i);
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

    /** One frame of the motes that sonar waves and the orb at (x, y) stir, outside the `reach` it collects within. Call before `update`. @returns whether any mote moved. */
    stir(dt: number, x: number, y: number, reach: number, view: Readonly<QueryBounds> = EVERYWHERE): boolean {
        return this.wake.update(dt, x, y, reach, view);
    }

    /** A sonar wave from (x, y), which `stir` runs through the motes. */
    startWave(kind: MoteWaveKind, x: number, y: number): void {
        this.wake.waves.start(kind, x, y);
    }

    /** See `MoteWake.glow`. */
    get glow(): Uint8Array {
        return this.wake.glow;
    }

    /** See `MoteWaves.writeGlows`. */
    writeGlows(out: Float32Array): void {
        this.wake.waves.writeGlows(out);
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
