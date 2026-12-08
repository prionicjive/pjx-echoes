import * as PIXI from 'pixi.js';
import { LidarConfig } from '../config/LidarConfig';
import { ColorUtils } from '../utils/ColorUtils';
import type { GlowPoint } from './LidarScan';

export class EdgeGlowSegment {
    /** Polyline along the wall (chords on curves), each point with its open-side normal. */
    readonly points: readonly GlowPoint[];
    age: number = 0;

    constructor(points: readonly GlowPoint[]) {
        this.points = points;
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

        // Shift toward open space by half the stroke width so the line sits on the wall
        // face rather than inset into the rock
        const offsetPx = LidarConfig.glowThickness * 0.5;

        for (let i = 0; i < this.points.length - 1; i++) {
            const a = this.points[i];
            const b = this.points[i + 1];
            const color = ColorUtils.lerp(a.color, b.color, 0.5);
            const pointAlpha = ((a.alpha ?? 1) + (b.alpha ?? 1)) * 0.5;
            if (pointAlpha <= 0) continue;

            gfx.moveTo(a.x * ppm + a.nx * offsetPx, a.y * ppm + a.ny * offsetPx);
            gfx.lineTo(b.x * ppm + b.nx * offsetPx, b.y * ppm + b.ny * offsetPx);
            gfx.stroke({
                width: LidarConfig.glowThickness,
                color: color,
                alpha: alpha * pointAlpha,
            });
        }
    }
}
