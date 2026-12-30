// Pure (no PIXI / Planck / DOM): the motes the moving orb pushes aside. Meters and seconds.
import { MotesConfig } from '../config/MotesConfig';
import type { GridRayHit, SpatialGrid } from '../utils/SpatialGrid';

const { wake: WAKE } = MotesConfig;
/** Slower than this a mote is at rest, m/s. */
const STILL = 0.02;
/** Pushed motes stop this far from the rock ahead of them, meters. */
const WALL_GAP = 0.2;

/** 0 up to `from`, 1 from `to` on, smooth between. */
function smoothstep(from: number, to: number, value: number): number {
    const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return t * t * (3 - 2 * t);
}

/** How fast a mote's path bends here, -1 to 1: neighbors bend alike, so a push breaks up into curls instead of straight lines. */
function bend(x: number, y: number, time: number): number {
    return 0.5 * (Math.sin(1.7 * x + 1.3 * Math.sin(1.1 * y + 0.4 * time)) + Math.sin(2.1 * y - 1.2 * Math.sin(1.4 * x - 0.5 * time)));
}

/** 0 to 1, a fixed value per mote: they answer a little differently, or the crowd would move like one sheet. */
function ownWay(i: number): number {
    return (i * 0.309017) % 1;
}

/**
 * Every mote has its own velocity. The passing orb nudges those just outside its pull, away from itself and a little
 * along its way. They then coast on, curl and slow down. Nothing farther out moves.
 */
export class MoteWake {
    /** `[vx, vy, ...]`, one pair per mote. */
    private readonly velocities: Float32Array;
    private readonly hit: GridRayHit = { t: 0, index: 0 };
    private x = NaN;
    private y = NaN;
    private vx = 0;
    private vy = 0;
    private time = 0;

    /** @param positions `[x, y, ...]`, changed in place. */
    constructor(private readonly positions: Float32Array, private readonly walls: SpatialGrid) {
        this.velocities = new Float32Array(positions.length);
    }

    /** One frame with the orb at (x, y), which collects within `reach` (0: it pushes nothing). @returns whether any mote moved. */
    update(dt: number, x: number, y: number, reach: number): boolean {
        if (dt <= 0) return false;
        this.time += dt;
        this.followOrb(dt, x, y);
        const { positions, velocities } = this;
        const pushing = reach > 0 && Math.hypot(this.vx, this.vy) > WAKE.minSpeed;
        const outer = reach + WAKE.width;
        const slow = Math.exp(-dt / WAKE.coast);
        let moved = false;
        for (let i = 0; i < positions.length; i += 2) {
            const dx = positions[i] - x;
            const dy = positions[i + 1] - y;
            const distanceSq = dx * dx + dy * dy;
            if (pushing && distanceSq < outer * outer) this.push(i, dt, dx, dy, Math.sqrt(distanceSq), reach);
            if (velocities[i] === 0 && velocities[i + 1] === 0) continue;
            moved = this.coast(i, dt, slow) || moved;
        }
        return moved;
    }

    /** Stops a mote, once the orb has caught it. */
    stop(i: number): void {
        this.velocities[i] = this.velocities[i + 1] = 0;
    }

    private followOrb(dt: number, x: number, y: number): void {
        const first = Number.isNaN(this.x);
        const follow = 1 - Math.exp(-dt / WAKE.smoothing);
        this.vx += ((first ? 0 : (x - this.x) / dt) - this.vx) * follow;
        this.vy += ((first ? 0 : (y - this.y) / dt) - this.vy) * follow;
        this.x = x;
        this.y = y;
    }

    /** Eases a mote toward the speed the orb gives it. Close in, where the orb collects, that is none. */
    private push(i: number, dt: number, dx: number, dy: number, distance: number, reach: number): void {
        if (distance === 0) return;
        const nearness = 1 - smoothstep(reach, reach + WAKE.width, distance);
        const outside = smoothstep(reach * WAKE.from, reach, distance);
        const speed = Math.hypot(this.vx, this.vy);
        const ux = dx / distance;
        const uy = dy / distance;
        // Never through rock: the orb moves only motes it has a clear line to
        if (this.walls.raycast(this.x, this.y, ux, uy, distance, this.hit)) return;
        // Full push straight ahead, half abeam, none behind
        const away = speed * (0.5 + 0.5 * (this.vx * ux + this.vy * uy) / speed) * WAKE.awayShare;
        const ease = (1 - Math.exp(-dt / WAKE.pickUp)) * nearness * (0.35 + 0.65 * ownWay(i));
        const { velocities } = this;
        velocities[i] += ((ux * away + this.vx * WAKE.alongShare) * outside - velocities[i]) * ease;
        velocities[i + 1] += ((uy * away + this.vy * WAKE.alongShare) * outside - velocities[i + 1]) * ease;
    }

    private coast(i: number, dt: number, slow: number): boolean {
        const { positions, velocities } = this;
        const x = positions[i];
        const y = positions[i + 1];
        const angle = (bend(x, y, this.time) + 1.6 * (ownWay(i) - 0.5)) * WAKE.curl * dt;
        const cos = Math.cos(angle) * slow;
        const sin = Math.sin(angle) * slow;
        const vx = velocities[i] * cos - velocities[i + 1] * sin;
        const vy = velocities[i] * sin + velocities[i + 1] * cos;
        const speed = Math.hypot(vx, vy);
        if (speed < STILL || this.walls.raycast(x, y, vx / speed, vy / speed, speed * dt + WALL_GAP, this.hit)) {
            this.stop(i);
            return false;
        }
        velocities[i] = vx;
        velocities[i + 1] = vy;
        positions[i] = x + vx * dt;
        positions[i + 1] = y + vy * dt;
        return true;
    }
}
