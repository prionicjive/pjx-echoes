import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { LidarConfig } from '../config/LidarConfig';
import { getRayDirections } from '../utils/LightPolygon';
import type { LightCollisionData } from '../utils/SpatialGrid';
import { Point } from '../utils/types';
import { EdgeGlowSegment } from './EdgeGlowSegment';
import { findOpenArcRuns, sampleLidarGradient, scanLidar } from './LidarScan';

type LidarPhase = 'expanding' | 'fading' | 'dead';

/**
 * One LIDAR pulse. The scan runs once, at construction (pure `scanLidar`); after that this class only times
 * the expanding wavefront, activates glows as it passes them and draws the arc. No per-frame allocation.
 */
export class LidarPulse {
    private readonly originX: number;
    private readonly originY: number;

    private currentRadius: number = 0;
    private phase: LidarPhase = 'expanding';
    private fadeAlpha: number = 1;

    /** Per-ray hit distance (maxRadius when open) and the shared, read-only [cos, sin] table of the same rays. */
    private readonly hitT: Float64Array;
    private readonly dirs: ArrayLike<number>;
    /** Scratch for `findOpenArcRuns` ([start, length] pairs). */
    private readonly arcRuns: Int32Array;

    /** Every glow, sorted by triggerRadius; [0, activated) are active, [drained, activated) not yet handed out. */
    private readonly glows: EdgeGlowSegment[];
    private activated = 0;
    private drained = 0;

    private readonly arcGraphics: PIXI.Graphics;

    constructor(origin: Point, collision: LightCollisionData) {
        this.originX = origin.x;
        this.originY = origin.y;
        this.arcGraphics = new PIXI.Graphics();
        this.arcGraphics.blendMode = 'add';

        const scan = scanLidar(origin.x, origin.y, collision);
        this.hitT = scan.hitT;
        this.dirs = getRayDirections(scan.numRays);
        this.arcRuns = new Int32Array(scan.numRays + 2);
        this.glows = scan.glows.map(g => new EdgeGlowSegment(g.points, g.triggerRadius, g.normal));
    }

    // ─── Update ─────────────────────────────────────────────────────────

    update(dt: number): void {
        if (this.phase === 'dead') return;

        if (this.phase === 'expanding') {
            this.currentRadius += LidarConfig.expansionSpeed * dt;
            if (this.currentRadius >= LidarConfig.maxRadius) {
                this.currentRadius = LidarConfig.maxRadius;
                this.phase = 'fading';
            }

            // Activate pending glows whose triggerRadius <= currentRadius
            while (this.activated < this.glows.length &&
                   this.glows[this.activated].triggerRadius <= this.currentRadius) {
                this.activated++;
            }
        }

        if (this.phase === 'fading') {
            if (LidarConfig.fadeOutDuration <= 0) {
                this.fadeAlpha = 0;
                this.phase = 'dead';
            } else {
                this.fadeAlpha -= dt / LidarConfig.fadeOutDuration;
                if (this.fadeAlpha <= 0) {
                    this.fadeAlpha = 0;
                    this.phase = 'dead';
                }
            }
        }
    }

    /** Appends the glows activated since the last drain to `out` (caller-owned). */
    drainNewGlows(out: EdgeGlowSegment[]): void {
        while (this.drained < this.activated) out.push(this.glows[this.drained++]);
    }

    // ─── Arc rendering ──────────────────────────────────────────────────

    renderArc(container: PIXI.Container): void {
        if (this.phase === 'dead') return;

        const ppm = Config.PixelsPerMeter;
        const radiusPx = this.currentRadius * ppm;
        const gfx = this.arcGraphics;
        gfx.clear();

        const color = sampleLidarGradient(this.currentRadius / LidarConfig.maxRadius);

        // Distance-based fade: lerp arcAlpha → 0 once radius passes arcFadeStartRatio
        const ratio = this.currentRadius / LidarConfig.maxRadius;
        const fadeStart = LidarConfig.arcFadeStartRatio;
        const distAlpha = ratio < fadeStart
            ? 1.0
            : 1.0 - (ratio - fadeStart) / (1.0 - fadeStart);
        const alpha = LidarConfig.arcAlpha * distAlpha * this.fadeAlpha;

        if (alpha > 0 && radiusPx > 0) {
            // One polyline per run of rays the wavefront has not hit a wall on yet
            const n = this.hitT.length;
            const dirs = this.dirs;
            const runs = findOpenArcRuns(this.hitT, this.currentRadius, this.arcRuns);
            for (let r = 0; r < runs; r++) {
                const start = this.arcRuns[r * 2];
                const length = this.arcRuns[r * 2 + 1];
                gfx.moveTo(dirs[start * 2] * radiusPx, dirs[start * 2 + 1] * radiusPx);
                for (let k = 1; k < length; k++) {
                    let i = start + k;
                    if (i >= n) i -= n;
                    gfx.lineTo(dirs[i * 2] * radiusPx, dirs[i * 2 + 1] * radiusPx);
                }
                gfx.stroke({ width: LidarConfig.arcThickness, color, alpha });
            }
        }

        gfx.x = this.originX * ppm;
        gfx.y = this.originY * ppm;
        container.addChild(gfx);
    }

    // ─── Lifecycle ──────────────────────────────────────────────────────

    isDead(): boolean {
        return this.phase === 'dead';
    }

    destroy(): void {
        this.arcGraphics.destroy();
    }
}
