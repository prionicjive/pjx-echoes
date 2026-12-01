import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { LidarConfig } from '../config/LidarConfig';
import { Point } from '../utils/types';
import type { LightCollisionData } from '../utils/SpatialGrid';
import { EdgeGlowSegment } from './EdgeGlowSegment';
import { GlowChunkPacker } from './GlowChunkPacker';
import { LidarPulse } from './LidarPulse';

export class LidarManager {
    private activePulse: LidarPulse | null = null;
    private cooldownTimer: number = 0;

    // Edge glows come in two modes, chosen by LidarConfig.glowDuration:
    //  - Retained (0 = glows never expire, the shipped setting): every glow is stroked ONCE into a chunked
    //    Graphics and kept; per frame the cost is a few static draws instead of re-stroking every segment.
    //  - Timed (> 0): glows fade, so the old path re-strokes `activeGlows` into one shared Graphics each frame.
    private activeGlows: EdgeGlowSegment[] = [];
    private readonly edgeGlowGraphics: PIXI.Graphics = new PIXI.Graphics();

    private readonly glowLayer = new PIXI.Container();
    private readonly glowChunks: PIXI.Graphics[] = [];
    private readonly packer = new GlowChunkPacker(LidarConfig.glowChunkSegments);
    private retainedGlows = 0;
    private retainedPoints = 0;
    /** Reused per frame: glows the pulse activated this frame (retained mode). */
    private readonly newGlowScratch: EdgeGlowSegment[] = [];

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

            if (this.isRetained()) {
                const fresh = this.newGlowScratch;
                this.activePulse.drainNewGlows(fresh);
                if (fresh.length > 0) this.retainGlows(fresh);
                fresh.length = 0;
            } else {
                this.activePulse.drainNewGlows(this.activeGlows);
            }

            if (this.activePulse.isDead()) {
                this.activePulse.destroy();
                this.activePulse = null;
            }
        }

        // Age timed glows and remove expired ones (retained glows never change, so there is nothing to age)
        if (this.activeGlows.length > 0) {
            for (const glow of this.activeGlows) {
                glow.update(dt);
            }
            this.activeGlows = this.activeGlows.filter(g => !g.isExpired());
        }
    }

    private isRetained(): boolean {
        return LidarConfig.glowDuration <= 0;
    }

    /** Strokes each new glow once into the open chunk (a new chunk Graphics is created when the packer says so). */
    private retainGlows(glows: readonly EdgeGlowSegment[]): void {
        const ppm = Config.PixelsPerMeter;
        for (const glow of glows) {
            const subSegments = glow.points.length - 1;
            if (subSegments < 1) continue;
            const { chunk, opened } = this.packer.place(subSegments);
            if (opened) {
                const gfx = new PIXI.Graphics();
                gfx.blendMode = 'add';
                this.glowChunks.push(gfx);
                this.glowLayer.addChild(gfx);
            }
            glow.render(this.glowChunks[chunk], ppm);
            this.retainedGlows++;
            this.retainedPoints += glow.points.length;
        }
    }

    render(container: PIXI.Container): void {
        container.removeChildren();

        // Render wavefront arc (pulse handles its own graphics)
        if (this.activePulse && !this.activePulse.isDead()) {
            this.activePulse.renderArc(container);
        }

        // Persistent edge glows: retained chunks are static (nothing to do per frame), timed ones are re-stroked
        if (this.isRetained()) {
            container.addChild(this.glowLayer);
            return;
        }
        this.edgeGlowGraphics.clear();
        const ppm = Config.PixelsPerMeter;

        for (const glow of this.activeGlows) {
            glow.render(this.edgeGlowGraphics, ppm);
        }

        container.addChild(this.edgeGlowGraphics);
    }

    /** Live edge-glow segments and their total points, i.e. what `render` strokes each frame (`?perf` overlay). */
    getDebugCounts(): { glowSegments: number; glowPoints: number } {
        let glowPoints = this.retainedPoints;
        for (const glow of this.activeGlows) glowPoints += glow.points.length;
        return { glowSegments: this.retainedGlows + this.activeGlows.length, glowPoints };
    }

    /** Clears all active state between levels. Does not destroy the Graphics object. */
    reset(): void {
        if (this.activePulse) {
            this.activePulse.destroy();
            this.activePulse = null;
        }
        this.activeGlows = [];
        this.edgeGlowGraphics.clear();
        this.clearRetainedGlows();
        this.cooldownTimer = 0;
    }

    /** Destroys every retained chunk (a Graphics that was only removed from its parent would keep its GPU geometry). */
    private clearRetainedGlows(): void {
        this.glowLayer.removeChildren();
        for (const gfx of this.glowChunks) gfx.destroy();
        this.glowChunks.length = 0;
        this.packer.reset();
        this.retainedGlows = 0;
        this.retainedPoints = 0;
    }

    /** Full teardown — only call when the manager itself will no longer be used. */
    destroy(): void {
        this.reset();
        this.edgeGlowGraphics.destroy();
        this.glowLayer.destroy();
    }
}
