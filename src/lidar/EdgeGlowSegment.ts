import * as PIXI from 'pixi.js';
import { LidarConfig } from '../config/LidarConfig';
import { ColorUtils } from '../utils/ColorUtils';
import { Point } from '../utils/types';

export interface GlowPoint {
    position: Point;   // world meters
    color: number;     // hex color based on ray depth at this point
}

export class EdgeGlowSegment {
    readonly points: GlowPoint[];
    readonly triggerRadius: number;
    readonly normal: { x: number; y: number }; // outward unit normal (toward open space)
    age: number = 0;

    constructor(points: GlowPoint[], triggerRadius: number, normal: { x: number; y: number }) {
        this.points = points;
        this.triggerRadius = triggerRadius;
        this.normal = normal;
    }

    update(dt: number): void {
        this.age += dt;
    }

    /**
     * Returns true if this glow has fully expired (past duration + fade).
     * A glowDuration of 0 means infinite — never expires.
     */
    isExpired(): boolean {
        const dur = LidarConfig.glowDuration;
        if (dur <= 0) return false; // infinite
        return this.age >= dur + LidarConfig.glowFadeDuration;
    }

    /**
     * Computes the current alpha for this glow based on age and config.
     */
    getAlpha(): number {
        const base = LidarConfig.glowBaseAlpha;
        const dur = LidarConfig.glowDuration;

        // Infinite lifespan — always full alpha
        if (dur <= 0) return base;

        // Still within active lifespan
        if (this.age < dur) return base;

        // Fading out
        const fadeElapsed = this.age - dur;
        const fadeDur = LidarConfig.glowFadeDuration;
        if (fadeDur <= 0) return 0;
        return base * Math.max(0, 1 - fadeElapsed / fadeDur);
    }

    /**
     * Draws sub-segments between consecutive points with lerped colors.
     */
    render(gfx: PIXI.Graphics, ppm: number): void {
        const alpha = this.getAlpha();
        if (alpha <= 0) return;

        // Shift outward by half the stroke width so the line sits on the wall
        // face rather than inset into the tile
        const offsetPx = LidarConfig.glowThickness * 0.5;
        const ox = this.normal.x * offsetPx;
        const oy = this.normal.y * offsetPx;

        for (let i = 0; i < this.points.length - 1; i++) {
            const a = this.points[i];
            const b = this.points[i + 1];
            const color = ColorUtils.lerp(a.color, b.color, 0.5);

            gfx.moveTo(a.position.x * ppm + ox, a.position.y * ppm + oy);
            gfx.lineTo(b.position.x * ppm + ox, b.position.y * ppm + oy);
            gfx.stroke({
                width: LidarConfig.glowThickness,
                color: color,
                alpha: alpha,
            });
        }
    }
}
