import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { LidarConfig } from '../config/LidarConfig';
import { EntityLooks } from '../config/EntityLooks';
import { nearestEdge, pingAlpha, pingExpired, shouldMerge, wallRunRanges } from './EdgeReveal';
import { traceLoopInterval, type LidarSurface, type TracedPoint } from './LidarSurface';

interface Ping {
    /** One polyline per lit range (two where the stretch crosses its loop's start). */
    readonly lines: TracedPoint[][];
    readonly x: number;
    readonly y: number;
    age: number;
}

/**
 * Sentry Echoes (a Modes drawer modifier): a Sentry's wall hit lights the continuous wall it hit (`wallRunRanges`: up
 * to `reach` each side, stopping at outside corners) in the Sentry light's purple, held briefly and then faded. Pings never touch the LIDAR's coverage and never map the cave.
 *
 * - `queue()` runs inside the physics step (Planck begin-contact), so it only records the hit point; `update()`
 *   finds the wall and traces the stretch outside the step.
 * - One additive Graphics in `lidarContainer` (masked play leaves that layer unmasked, like LIDAR). It is attached
 *   once (re-adding a child every frame would rebuild the stage's instruction set) and re-stroked only while pings
 *   are alive: one stroke per traced line.
 * - Page lifetime, like `LidarManager`: `reset()` on every level teardown and when the mode is switched off.
 */
export class EdgeRevealLayer {
    private readonly gfx = new PIXI.Graphics();
    private pings: Ping[] = [];
    /** Hits recorded during the physics steps: contact x, y and the Sentry's centre x, y, with the surface they were on. */
    private readonly pending: number[] = [];
    private pendingSurface: LidarSurface | null = null;
    private readonly edgeScratch: number[] = [];
    private readonly rangeScratch: number[] = [];
    /** The Graphics still shows strokes that must be cleared once the last ping is gone. */
    private drawn = false;

    constructor() {
        this.gfx.blendMode = 'add';
    }

    /** Live pings (`?debug` counter). */
    get liveCount(): number {
        return this.pings.length;
    }

    /**
     * A Sentry centred at (ox, oy) hit a wall at (x, y), meters, on `surface` (the current level's walls). Safe inside
     * the physics step: it only records the numbers.
     */
    queue(x: number, y: number, ox: number, oy: number, surface: LidarSurface): void {
        if (surface !== this.pendingSurface) {
            this.pending.length = 0;
            this.pendingSurface = surface;
        }
        this.pending.push(x, y, ox, oy);
    }

    update(dt: number): void {
        const C = LidarConfig.sentryEcho;
        for (const ping of this.pings) ping.age += dt;
        if (this.pings.length > 0 && pingExpired(this.pings[0].age, C.hold, C.fade)) {
            this.pings = this.pings.filter(p => !pingExpired(p.age, C.hold, C.fade));
        }

        const surface = this.pendingSurface;
        if (surface && this.pending.length > 0) {
            const p = this.pending;
            for (let i = 0; i < p.length; i += 4) this.startPing(surface, p[i], p[i + 1], p[i + 2], p[i + 3]);
            this.pending.length = 0;
        }
    }

    private startPing(surface: LidarSurface, x: number, y: number, ox: number, oy: number): void {
        const C = LidarConfig.sentryEcho;
        if (shouldMerge(this.pings, x, y, C.mergeDistance, C.mergeWindow)) return;
        const edge = nearestEdge(surface.collision, x, y, C.edgeSearch, this.edgeScratch);
        if (edge < 0) return;
        const ranges = this.rangeScratch;
        ranges.length = 0;
        const count = wallRunRanges(surface, edge, x, y, ox, oy, C.reach, ranges);
        const lines: TracedPoint[][] = [];
        for (let r = 0; r < count; r++) {
            lines.push(traceLoopInterval(surface, surface.edgeLoop[edge], ranges[r * 2], ranges[r * 2 + 1]));
        }
        ranges.length = 0;
        if (lines.length === 0) return;
        this.pings.push({ lines, x, y, age: 0 });
        if (this.pings.length > C.maxPings) this.pings.shift(); // oldest first
    }

    /** Keeps the Graphics attached to `container`; re-strokes it only while pings are alive. */
    render(container: PIXI.Container): void {
        if (this.gfx.parent !== container) container.addChild(this.gfx);
        if (this.pings.length === 0) {
            if (this.drawn) {
                this.gfx.clear();
                this.drawn = false;
            }
            return;
        }

        const C = LidarConfig.sentryEcho;
        const ppm = Config.PixelsPerMeter;
        const offset = C.thickness * 0.5; // sit on the wall face, not inset into the rock (as EdgeGlowSegment)
        const color = EntityLooks.Sentry.light?.startColor ?? EntityLooks.Sentry.sprite.color;
        const g = this.gfx;
        g.clear();
        for (const ping of this.pings) {
            const alpha = pingAlpha(ping.age, C.hold, C.fade, C.alpha);
            if (alpha <= 0) continue;
            for (const line of ping.lines) {
                if (line.length < 2) continue;
                g.moveTo(line[0].x * ppm + line[0].nx * offset, line[0].y * ppm + line[0].ny * offset);
                for (let i = 1; i < line.length; i++) g.lineTo(line[i].x * ppm + line[i].nx * offset, line[i].y * ppm + line[i].ny * offset);
                g.stroke({ width: C.thickness, color, alpha });
            }
        }
        this.drawn = true;
    }

    /** Drops every ping and pending hit (level teardown, mode switched off). Keeps the Graphics. */
    reset(): void {
        this.pings = [];
        this.pending.length = 0;
        this.pendingSurface = null;
        this.gfx.clear();
        this.drawn = false;
    }
}
