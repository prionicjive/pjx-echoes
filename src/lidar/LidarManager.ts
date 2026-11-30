import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { LidarConfig } from '../config/LidarConfig';
import { Point } from '../utils/types';
import type { LightCollisionData } from '../utils/SpatialGrid';
import { EdgeGlowSegment } from './EdgeGlowSegment';
import { LidarPulse } from './LidarPulse';

export class LidarManager {
    private activePulse: LidarPulse | null = null;
    private cooldownTimer: number = 0;

    // Persistent pool of edge glows — survives pulse death, supports multiple pulses
    private activeGlows: EdgeGlowSegment[] = [];

    // Shared graphics object for all edge glow rendering
    private edgeGlowGraphics: PIXI.Graphics = new PIXI.Graphics();

    /** Called only when a pulse actually starts (not on cooldown / active-pulse no-ops). */
    onFired: (() => void) | null = null;

    constructor() {
        this.edgeGlowGraphics.blendMode = 'add';
    }

    /**
     * Attempt to fire a new LIDAR pulse from the given origin.
     * No-ops if a pulse is already active or cooldown hasn't elapsed.
     */
    fire(origin: Point, collision: LightCollisionData): void {
        if (this.activePulse && !this.activePulse.isDead()) return;
        if (this.cooldownTimer > 0) return;

        // Clean up previous dead pulse
        if (this.activePulse) {
            this.activePulse.destroy();
            this.activePulse = null;
        }

        this.activePulse = new LidarPulse(origin, collision);
        this.cooldownTimer = LidarConfig.cooldown;
        this.onFired?.();
    }

    update(dt: number): void {
        // Tick cooldown
        if (this.cooldownTimer > 0) {
            this.cooldownTimer -= dt;
            if (this.cooldownTimer < 0) this.cooldownTimer = 0;
        }

        // Update active pulse and drain newly activated glows
        if (this.activePulse) {
            this.activePulse.update(dt);

            const newGlows = this.activePulse.drainNewGlows();
            if (newGlows.length > 0) {
                this.activeGlows.push(...newGlows);
            }

            if (this.activePulse.isDead()) {
                this.activePulse.destroy();
                this.activePulse = null;
            }
        }

        // Age all active glows and remove expired ones
        for (const glow of this.activeGlows) {
            glow.update(dt);
        }
        this.activeGlows = this.activeGlows.filter(g => !g.isExpired());
    }

    render(container: PIXI.Container): void {
        container.removeChildren();

        // Render wavefront arc (pulse handles its own graphics)
        if (this.activePulse && !this.activePulse.isDead()) {
            this.activePulse.renderArc(container);
        }

        // Render all persistent edge glows
        this.edgeGlowGraphics.clear();
        const ppm = Config.PixelsPerMeter;

        for (const glow of this.activeGlows) {
            glow.render(this.edgeGlowGraphics, ppm);
        }

        container.addChild(this.edgeGlowGraphics);
    }

    /** Live edge-glow segments and their total points, i.e. what `render` strokes each frame (`?perf` overlay). */
    getDebugCounts(): { glowSegments: number; glowPoints: number } {
        let glowPoints = 0;
        for (const glow of this.activeGlows) glowPoints += glow.points.length;
        return { glowSegments: this.activeGlows.length, glowPoints };
    }

    /** Clears all active state between levels. Does not destroy the Graphics object. */
    reset(): void {
        if (this.activePulse) {
            this.activePulse.destroy();
            this.activePulse = null;
        }
        this.activeGlows = [];
        this.edgeGlowGraphics.clear();
        this.cooldownTimer = 0;
    }

    /** Full teardown — only call when the manager itself will no longer be used. */
    destroy(): void {
        this.reset();
        this.edgeGlowGraphics.destroy();
    }
}
