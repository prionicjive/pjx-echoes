import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import type { PulseRingStyle } from '../config/StalkerConfig';
import { getRayDirections } from '../utils/LightPolygon';
import { pingAlpha, pingExpired } from './EdgeReveal';

/** Chords per circle (never PIXI arcs: CLAUDE.md Gotchas). */
const RING_CHORDS = 32;
/** Live rings kept; beyond this the oldest is dropped. */
const MAX_RINGS = 16;

interface Ring {
    readonly x: number;
    readonly y: number;
    readonly style: PulseRingStyle;
    readonly color: number;
    age: number;
}

/**
 * Short fading rings on the LIDAR layer (a Stalker hit by a pulse, its death reveal). `lidarContainer` is unmasked in
 * Hardcore Mode, so they show outside the player's light. One additive Graphics, attached once and re-stroked only
 * while rings are alive; each ring grows from `style.from` to `style.to` meters over `style.grow` seconds at full
 * alpha, then fades over `style.fade`. Owned by `LidarManager` (page lifetime, `reset()` per level).
 */
export class PulseRings {
    private readonly gfx = new PIXI.Graphics();
    private readonly dirs = getRayDirections(RING_CHORDS);
    private rings: Ring[] = [];
    /** The Graphics still shows strokes that must be cleared once the last ring is gone. */
    private drawn = false;

    constructor() {
        this.gfx.blendMode = 'add';
    }

    get liveCount(): number {
        return this.rings.length;
    }

    /** A ring centred at (x, y), meters. */
    add(x: number, y: number, style: PulseRingStyle, color: number): void {
        this.rings.push({ x, y, style, color, age: 0 });
        if (this.rings.length > MAX_RINGS) this.rings.shift();
    }

    update(dt: number): void {
        if (this.rings.length === 0) return;
        for (const ring of this.rings) ring.age += dt;
        if (this.rings.some(r => pingExpired(r.age, r.style.grow, r.style.fade))) {
            this.rings = this.rings.filter(r => !pingExpired(r.age, r.style.grow, r.style.fade));
        }
    }

    render(container: PIXI.Container): void {
        if (this.gfx.parent !== container) container.addChild(this.gfx);
        if (this.rings.length === 0) {
            if (this.drawn) {
                this.gfx.clear();
                this.drawn = false;
            }
            return;
        }

        const g = this.gfx;
        const ppm = Config.PixelsPerMeter;
        const dirs = this.dirs;
        g.clear();
        for (const ring of this.rings) {
            const { style } = ring;
            const alpha = pingAlpha(ring.age, style.grow, style.fade, style.alpha);
            if (alpha <= 0) continue;
            const grown = style.grow > 0 ? Math.min(1, ring.age / style.grow) : 1;
            const r = (style.from + (style.to - style.from) * grown) * ppm;
            const cx = ring.x * ppm, cy = ring.y * ppm;
            g.moveTo(cx + dirs[0] * r, cy + dirs[1] * r);
            for (let i = 1; i <= RING_CHORDS; i++) {
                const j = (i % RING_CHORDS) * 2;
                g.lineTo(cx + dirs[j] * r, cy + dirs[j + 1] * r);
            }
            g.stroke({ width: style.thickness, color: ring.color, alpha });
        }
        this.drawn = true;
    }

    /** Drops every ring (level teardown). Keeps the Graphics. */
    reset(): void {
        this.rings = [];
        this.gfx.clear();
        this.drawn = false;
    }

    destroy(): void {
        this.gfx.destroy();
    }
}
