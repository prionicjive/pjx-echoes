// Pure (no PIXI / Planck / DOM): the motes the moving orb pushes aside and sonar waves stir up. Meters and seconds.
import { MotesConfig } from '../config/MotesConfig';
import { MoteWaves, type MoteWave } from './MoteWaves';
import { RockClearance } from './RockClearance';
import type { GridRayHit, QueryBounds, SpatialGrid } from '../utils/SpatialGrid';

const { wake: WAKE, waves: WAVES } = MotesConfig;
/** Slower than this a mote is at rest, m/s. */
const STILL = 0.02;
/** The motes in play are listed again after this long (seconds), with this much room around what is seen and around the orb's reach (meters). */
const LIST_SECONDS = 0.15;
const LIST_SLACK = 2;
const ORB_ROOM = 5;
const RIDING = 1;
/** Let go by the front, at the rock or at the end of its way: the mote flies on by its own momentum and ricochets. */
const SPENT = 2;
/** Different eddies at any moment. */
const EDDIES = 64;
/** Riding motes make up for falling behind a wave's front in about this long, seconds. */
const CATCH_UP = 0.3;
/** Pushed motes stop this far from the rock ahead of them, meters. */
const WALL_GAP = 0.2;

/** 0 up to `from`, 1 from `to` on, smooth between. */
function smoothstep(from: number, to: number, value: number): number {
    const t = Math.min(Math.max((value - from) / (to - from), 0), 1);
    return t * t * (3 - 2 * t);
}

function inside(view: Readonly<QueryBounds>, x: number, y: number): boolean {
    return x > view.minX && x < view.maxX && y > view.minY && y < view.maxY;
}

/** How fast a mote's path bends here, -1 to 1: neighbors bend alike, so a push breaks up into curls instead of straight lines. */
function bend(x: number, y: number, time: number): number {
    return 0.5 * (Math.sin(1.7 * x + 1.3 * Math.sin(1.1 * y + 0.4 * time)) + Math.sin(2.1 * y - 1.2 * Math.sin(1.4 * x - 0.5 * time)));
}

/** 0 to 1, a fixed value per mote: they answer a little differently, or the crowd would move like one sheet. */
function ownWay(i: number): number {
    return (i * 0.309017) % 1;
}

/** The few motes that turbulence kicks back while a wave sweeps the others along. Always the same ones, or a second pulse would leave next to none. */
function isScattered(i: number): boolean {
    return (i * 0.377439) % 1 < WAVES.scattered;
}

/** How far from its origin (meters) a wave drives this mote, rock permitting. They are let go over its last part, or they would all stop in one ring. */
function carriedTo(i: number, wave: MoteWave): number {
    return wave.reach * (WAVES.carryTo + (1 - WAVES.carryTo) * ownWay(i * 2.118));
}

/** Speed (m/s) that keeps a mote `distance` from the origin riding along just behind the wave's front. */
function rideSpeed(i: number, wave: MoteWave, distance: number): number {
    const own = ownWay(i * 2.443);
    const lag = WAVES.lag.min + (WAVES.lag.max - WAVES.lag.min) * own * own; // most ride close behind it
    const frontSpeed = wave.to < wave.reach ? wave.speed : 0;
    return Math.max(0, Math.min(frontSpeed + (wave.to - lag - distance) / CATCH_UP, 1.5 * wave.speed));
}

/** How far a mote let go at this speed flies on before it rests, meters: `settle`'s drag, added up. */
function flyOn(speed: number): number {
    return WAVES.calm * WAVES.glide * Math.log(1 + speed / WAVES.glide);
}

/** Whether the wave's front passes this point this frame. */
function isPassing(wave: MoteWave, x: number, y: number): boolean {
    const dx = x - wave.x;
    const dy = y - wave.y;
    const distanceSq = dx * dx + dy * dy;
    return distanceSq < wave.to * wave.to && distanceSq >= wave.from * wave.from && distanceSq > 0;
}

/**
 * Every mote has its own velocity. The passing orb nudges those just outside its pull, away from itself and a little
 * along its way. They then coast on, curl and slow down. Nothing farther out moves,
 * unless a sonar wave (`waves`) reaches it: that sweeps a mote along with its front, bouncing off rock, until it settles
 * wherever it ends up. A few are kicked back instead, and stay near where they were.
 */
export class MoteWake {
    /** `[vx, vy, ...]`, one pair per mote. */
    private readonly velocities: Float32Array;
    /** `RIDING` from when a wave throws a mote, `SPENT` once it has hit rock, 0 when it has settled. */
    private readonly stirs: Uint8Array;
    /** When a pulse last lit each mote (`time`; 0: it is dark). */
    private readonly litAt: Float32Array;
    /** How brightly each mote still glows from the pulse that hit it, 0 to 255, in every other byte (the GPU wants pairs). */
    readonly glow: Uint8Array;
    /** This frame's eddies, `[x, y, ...]` directions times gust: motes share `EDDIES` of them, which spares a few trig calls per mote. */
    private readonly eddies = new Float32Array(EDDIES * 2);
    /** Scratch of `blow`. */
    private readonly air = { x: 0, y: 0 };
    /** Where each mote was placed. The ones that waves only scatter stay within `WAVES.leash` of it. */
    private readonly homes: Float32Array;
    private readonly clearance: RockClearance;
    readonly waves = new MoteWaves();
    /** Indices into `positions` of the motes in play, `nearCount` of them (`listNear`). */
    readonly near: Int32Array;
    nearCount = 0;
    private listAge = Infinity;
    private listedWaves = 0;
    private readonly listed = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    private readonly hit: GridRayHit = { t: 0, index: 0 };
    private x = NaN;
    private y = NaN;
    private vx = 0;
    private vy = 0;
    private time = 0;

    /** @param positions `[x, y, ...]`, changed in place. */
    constructor(private readonly positions: Float32Array, private readonly walls: SpatialGrid) {
        this.velocities = new Float32Array(positions.length);
        this.stirs = new Uint8Array(positions.length / 2);
        this.litAt = new Float32Array(positions.length / 2);
        this.glow = new Uint8Array(positions.length);
        this.near = Int32Array.from({ length: positions.length / 2 }, (_, m) => m * 2); // all, until first listed
        this.nearCount = this.near.length;
        this.homes = positions.slice();
        this.clearance = new RockClearance(walls);
    }

    /** One frame with the orb at (x, y), which collects within `reach` (0: it pushes nothing). Waves only stir motes within `view` (meters), which is all anyone sees. @returns whether any mote moved. */
    update(dt: number, x: number, y: number, reach: number, view: Readonly<QueryBounds>): boolean {
        if (dt <= 0) return false;
        this.time += dt;
        this.followOrb(dt, x, y);
        this.waves.advance(dt);
        const { live } = this.waves;
        if (live.length > 0) this.turnEddies();
        this.listNear(dt, x, y, view);
        const { positions, velocities, near } = this;
        const pushing = reach > 0 && Math.hypot(this.vx, this.vy) > WAKE.minSpeed;
        const outer = reach + WAKE.width;
        const slow = Math.exp(-dt / WAKE.coast);
        const airSlow = Math.exp(-dt / WAVES.coast);
        let moved = false;
        for (let n = 0; n < this.nearCount; n++) {
            const i = near[n];
            const dx = positions[i] - x;
            const dy = positions[i + 1] - y;
            const distanceSq = dx * dx + dy * dy;
            if (pushing && distanceSq < outer * outer) this.push(i, dt, dx, dy, Math.sqrt(distanceSq), reach);
            const stirred = this.stirs[i / 2] > 0;
            if ((stirred || live.length > 0) && !inside(view, positions[i], positions[i + 1])) {
                moved = this.landUnseen(i, stirred) || moved;
            } else {
                for (let w = 0; w < live.length; w++) this.ride(i, live[w], distanceSq, reach);
            }
            if (this.stirs[i / 2] > 0) {
                this.settle(i, dt, airSlow);
                moved = true;
                continue;
            }
            if (velocities[i] === 0 && velocities[i + 1] === 0) continue;
            moved = this.coast(i, dt, slow) || moved;
        }
        return moved;
    }

    /**
     * Keeps `near` up to date: the motes in and around `view`, the orb and the live waves, the only ones looked at every frame (a deep cave
     * has 36,000). Listed again often enough that none drifts or scrolls into play unlisted.
     */
    private listNear(dt: number, x: number, y: number, view: Readonly<QueryBounds>): void {
        const { listed, positions, near } = this;
        const { live } = this.waves;
        this.listAge += dt;
        const jumped = Math.abs(view.minX - listed.minX) > LIST_SLACK / 2 || Math.abs(view.maxX - listed.maxX) > LIST_SLACK / 2
            || Math.abs(view.minY - listed.minY) > LIST_SLACK / 2 || Math.abs(view.maxY - listed.maxY) > LIST_SLACK / 2;
        if (this.listAge < LIST_SECONDS && !jumped && live.length === this.listedWaves) return;
        this.listedWaves = live.length;
        this.listAge = 0;
        Object.assign(listed, view);
        let minX = Math.min(view.minX, x - ORB_ROOM) - LIST_SLACK;
        let maxX = Math.max(view.maxX, x + ORB_ROOM) + LIST_SLACK;
        let minY = Math.min(view.minY, y - ORB_ROOM) - LIST_SLACK;
        let maxY = Math.max(view.maxY, y + ORB_ROOM) + LIST_SLACK;
        for (const wave of live) {
            minX = Math.min(minX, wave.x - wave.reach);
            maxX = Math.max(maxX, wave.x + wave.reach);
            minY = Math.min(minY, wave.y - wave.reach);
            maxY = Math.max(maxY, wave.y + wave.reach);
        }
        let count = 0;
        for (let i = 0; i < positions.length; i += 2) {
            if (positions[i] > minX && positions[i] < maxX && positions[i + 1] > minY && positions[i + 1] < maxY) near[count++] = i;
            else if (this.stirs[i / 2] > 0 || this.velocities[i] !== 0 || this.velocities[i + 1] !== 0) this.stop(i);
        }
        this.nearCount = count;
    }

    /** Stops a mote, once the orb has caught it. */
    stop(i: number): void {
        this.velocities[i] = this.velocities[i + 1] = this.stirs[i / 2] = this.litAt[i / 2] = this.glow[i] = 0;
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

    /** Throws a mote if the wave's front passes it this frame. `orbDistanceSq`, `reach`: motes the orb is drawing in are its own. */
    private ride(i: number, wave: MoteWave, orbDistanceSq: number, reach: number): void {
        const { positions, velocities } = this;
        if (!isPassing(wave, positions[i], positions[i + 1])) return;
        const dx = positions[i] - wave.x;
        const dy = positions[i + 1] - wave.y;
        const free = reach > 0 ? smoothstep(reach * WAKE.from, reach, Math.sqrt(orbDistanceSq)) : 1;
        if (free === 0) return;
        const distance = Math.sqrt(dx * dx + dy * dy);
        // Rock shelters the motes behind it
        if (this.walls.raycast(wave.x, wave.y, dx / distance, dy / distance, distance, this.hit)) return;
        const share = distance / wave.reach;
        const speed = wave.push * (1 - 0.5 * share) * (1 - smoothstep(0.75, 1, share)) * free * (0.4 + 0.6 * ownWay(i));
        // A scattered mote is kicked back, every which way
        const angle = Math.atan2(dy, dx) + (isScattered(i) ? Math.PI : 0) + (2 * ownWay(i * 2.443) - 1) * (isScattered(i) ? 1.5 : WAVES.spread);
        const vx = velocities[i] + Math.cos(angle) * speed;
        const vy = velocities[i + 1] + Math.sin(angle) * speed;
        const cap = Math.min(1, wave.speed * WAVES.maxFrontShare / Math.hypot(vx, vy));
        velocities[i] = vx * cap;
        velocities[i + 1] = vy * cap;
        this.stirs[i / 2] = RIDING;
        if (wave.lights) this.litAt[i / 2] = this.time;
    }

    /** What nobody sees needs no flight: a mote that a wave has in its grip out of sight goes straight to where it would come to rest. @returns whether it moved. */
    private landUnseen(i: number, stirred: boolean): boolean {
        const { positions } = this;
        const x = positions[i];
        const y = positions[i + 1];
        const { live } = this.waves;
        let w = 0;
        while (w < live.length && !(stirred ? live[w].age < live[w].blow : isPassing(live[w], x, y))) w++;
        let ux = this.velocities[i];
        let uy = this.velocities[i + 1];
        let way = flyOn(Math.sqrt(ux * ux + uy * uy));
        const driven = w < live.length && this.stirs[i / 2] !== SPENT;
        if (stirred) this.stop(i);
        if (isScattered(i) || !(stirred || driven)) return false;
        if (driven) {
            const wave = live[w];
            ux = x - wave.x;
            uy = y - wave.y;
            const out = Math.sqrt(ux * ux + uy * uy);
            if (!stirred && this.walls.raycast(wave.x, wave.y, ux / out, uy / out, out, this.hit)) return false;
            way = Math.max(0, carriedTo(i, wave) - out) + flyOn(wave.speed);
        }
        const length = Math.sqrt(ux * ux + uy * uy);
        if (length === 0) return false;
        ux /= length;
        uy /= length;
        // Strewn over the last stretch before the rock
        const free = this.walls.raycast(x, y, ux, uy, way + WALL_GAP, this.hit) ? Math.max(0, this.hit.t - WALL_GAP - 2 * ownWay(i * 2.443)) : way;
        positions[i] = x + ux * free;
        positions[i + 1] = y + uy * free;
        return free > 0;
    }

    /** One frame of a mote a wave has stirred: the air drives and batters it, then it flies on, slows down and meanders to rest where it is. It bounces off rock all the way. */
    private settle(i: number, dt: number, airSlow: number): void {
        const { positions, velocities, homes } = this;
        const x = positions[i];
        const y = positions[i + 1];
        if (this.litAt[i / 2] > 0) {
            const left = Math.max(0, 1 - (this.time - this.litAt[i / 2]) / WAVES.hitGlow.seconds);
            this.glow[i] = 255 * left;
            if (left === 0) this.litAt[i / 2] = 0;
        }
        const blown = this.blow(i, x, y);
        const before = Math.sqrt(velocities[i] * velocities[i] + velocities[i + 1] * velocities[i + 1]);
        const free = !blown || this.stirs[i / 2] === SPENT;
        // On its own, fast motes lose speed sooner than slow ones: a flight, then a long drift
        const slow = free ? Math.exp(-dt / WAVES.calm * (1 + before / WAVES.glide)) : airSlow;
        // `blow` leaves no air where it is calm
        let vx = velocities[i] * slow + this.air.x * (1 - slow);
        let vy = velocities[i + 1] * slow + this.air.y * (1 - slow);
        if (!blown && vx * vx + vy * vy < STILL * STILL) {
            // At rest, but its glow may still have to fade
            velocities[i] = velocities[i + 1] = 0;
            if (this.litAt[i / 2] === 0) this.stop(i);
            return;
        }
        if (free) {
            // So small a turn needs no sine or cosine
            const angle = bend(x, y, this.time) * WAKE.curl * dt;
            const straight = vx;
            vx -= vy * angle;
            vy += straight * angle;
        }
        velocities[i] = vx;
        velocities[i + 1] = vy;
        // A scattered mote gets ever less far from its place. It is never pulled back.
        const dx = x - homes[i];
        const dy = y - homes[i + 1];
        const farSq = dx * dx + dy * dy;
        const outward = vx * dx + vy * dy;
        if (isScattered(i) && outward > 0 && farSq > WAVES.leash * WAVES.leash / 4) {
            const held = smoothstep(WAVES.leash / 2, WAVES.leash, Math.sqrt(farSq)) * outward / farSq;
            vx -= dx * held;
            vy -= dy * held;
        }
        const speed = Math.sqrt(vx * vx + vy * vy);
        const ahead = speed * dt + WALL_GAP;
        if (speed > 0 && !this.clearance.isClear(x, y, ahead) && this.walls.raycast(x, y, vx / speed, vy / speed, ahead, this.hit)) {
            // Turned this frame, on its way the next
            const { a, b } = this.walls.segments[this.hit.index];
            const wx = b.x - a.x;
            const wy = b.y - a.y;
            const along = (vx * wx + vy * wy) / (wx * wx + wy * wy);
            this.stirs[i / 2] = SPENT;
            velocities[i] = (2 * along * wx - vx) * WAVES.bounce;
            velocities[i + 1] = (2 * along * wy - vy) * WAVES.bounce;
            return;
        }
        positions[i] = x + vx * dt;
        positions[i + 1] = y + vy * dt;
    }

    private turnEddies(): void {
        const { min, max } = WAVES.eddyTurn;
        for (let e = 0; e < EDDIES; e++) {
            const own = ownWay(e);
            const angle = 2 * Math.PI * ownWay(e * 2.443) + (e % 2 === 0 ? -1 : 1) * (min + (max - min) * own) * this.time;
            const gust = WAVES.eddy * (0.65 + 0.35 * Math.sin(3 * this.time + 2 * Math.PI * own));
            this.eddies[e * 2] = Math.cos(angle) * gust;
            this.eddies[e * 2 + 1] = Math.sin(angle) * gust;
        }
    }

    /** The air at a stirred mote, into `air`: along with each wave's front (not for the scattered ones), with eddies. @returns whether any wave still blows here. */
    private blow(i: number, x: number, y: number): boolean {
        const { air } = this;
        const { live } = this.waves;
        air.x = air.y = 0;
        let blown = false;
        let spent = this.stirs[i / 2] === SPENT || isScattered(i);
        for (let w = 0; w < live.length; w++) {
            const wave = live[w];
            if (wave.age >= wave.blow) continue;
            const dx = x - wave.x;
            const dy = y - wave.y;
            const distance = Math.sqrt(dx * dx + dy * dy); // `Math.hypot` is several times slower, and this runs for thousands of motes
            if (distance === 0 || distance > wave.reach) continue;
            blown = true;
            const { force } = wave;
            if (!spent && distance > carriedTo(i, wave)) {
                this.stirs[i / 2] = SPENT;
                spent = true;
            }
            const wind = spent ? 0 : rideSpeed(i, wave, distance) / distance;
            const eddy = i / 2 % EDDIES * 2;
            air.x += dx * wind + this.eddies[eddy] * force;
            air.y += dy * wind + this.eddies[eddy + 1] * force;
        }
        return blown;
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
