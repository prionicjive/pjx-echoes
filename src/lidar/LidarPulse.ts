import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { DEFAULT_PULSE_STYLE, LidarConfig, type LidarPulseStyle } from '../config/LidarConfig';
import { getRayDirections } from '../utils/LightPolygon';
import { Point } from '../utils/types';
import { findOpenArcRuns, sampleLidarGradient, scanLidar, type ScanStretch } from './LidarScan';
import type { LidarSurface } from './LidarSurface';
import { LidarWavefront } from './LidarWavefront';

/**
 * One LIDAR pulse. The scan runs once, at construction (pure `scanLidar`); the pure `LidarWavefront` times the
 * expansion and activates wall stretches as it passes them; this class adds the arc. No per-frame allocation.
 */
export class LidarPulse {
    readonly originX: number;
    readonly originY: number;

    /** Per-ray hit distance (maxRadius when open) and the shared, read-only [cos, sin] table of the same rays. */
    private readonly hitT: Float64Array;
    private readonly dirs: ArrayLike<number>;
    /** Scratch for `findOpenArcRuns` ([start, length] pairs). */
    private readonly arcRuns: Int32Array;

    /** Times the expansion over the scan's stretches (sorted by triggerRadius). */
    private readonly wave: LidarWavefront<ScanStretch>;

    private readonly arcGraphics: PIXI.Graphics;

    constructor(origin: Point, surface: LidarSurface, readonly style: LidarPulseStyle = DEFAULT_PULSE_STYLE) {
        this.originX = origin.x;
        this.originY = origin.y;
        this.arcGraphics = new PIXI.Graphics();
        this.arcGraphics.blendMode = 'add';
        // The arc is drawn around its origin, which never moves
        this.arcGraphics.position.set(origin.x * Config.PixelsPerMeter, origin.y * Config.PixelsPerMeter);

        const scan = scanLidar(origin.x, origin.y, surface);
        this.hitT = scan.hitT;
        this.dirs = getRayDirections(scan.numRays);
        this.arcRuns = new Int32Array(scan.numRays + 2);
        this.wave = new LidarWavefront(scan.stretches);
    }

    // ─── Update ─────────────────────────────────────────────────────────

    update(dt: number): void {
        this.wave.update(dt);
    }

    /** Appends the stretches activated since the last drain to `out` (caller-owned). */
    drainNewStretches(out: ScanStretch[]): void {
        this.wave.drain(out);
    }

    /** Meters the wavefront has reached. */
    get radius(): number {
        return this.wave.radius;
    }

    /** True while the wavefront still grows (false from the frame it reaches its max radius). */
    isExpanding(): boolean {
        return this.wave.phase === 'expanding';
    }

    // ─── Arc rendering ──────────────────────────────────────────────────

    /**
     * The arc's Graphics. `LidarManager` attaches it once, when the pulse starts, and `destroy()` takes it off again:
     * an add / remove on the stage makes PIXI rebuild its whole instruction set, so nothing is re-added per frame.
     */
    get arc(): PIXI.Graphics {
        return this.arcGraphics;
    }

    /** Redraws the wavefront arc in place (empty once the wave is dead). */
    renderArc(): void {
        const gfx = this.arcGraphics;
        gfx.clear();
        if (this.wave.isDead()) return;

        const ppm = Config.PixelsPerMeter;
        const radiusPx = this.wave.radius * ppm;

        const style = this.style;
        const color = sampleLidarGradient(this.wave.radius / LidarConfig.maxRadius, style.gradient);

        // Distance-based fade: lerp arcAlpha → 0 once radius passes arcFadeStartRatio
        const ratio = this.wave.radius / LidarConfig.maxRadius;
        const fadeStart = LidarConfig.arcFadeStartRatio;
        const distAlpha = ratio < fadeStart
            ? 1.0
            : 1.0 - (ratio - fadeStart) / (1.0 - fadeStart);
        const alpha = LidarConfig.arcAlpha * distAlpha * this.wave.fadeAlpha;

        if (alpha > 0 && radiusPx > 0) {
            this.strokeArc(this.wave.radius, style.arcThickness, color, alpha);
            // Trailing echoes (a styled pulse): the open rays at their own, smaller radius, so they stop at walls too
            for (const echo of style.echoArcs) {
                const r = this.wave.radius - echo.lag;
                if (r <= 0) continue;
                this.strokeArc(r, echo.thickness, sampleLidarGradient(r / LidarConfig.maxRadius, style.gradient), alpha * echo.alpha);
            }
        }
    }

    /** One polyline per run of rays still open at `radius` meters (the wavefront has not hit a wall on them yet). */
    private strokeArc(radius: number, width: number, color: number, alpha: number): void {
        const gfx = this.arcGraphics;
        const radiusPx = radius * Config.PixelsPerMeter;
        const n = this.hitT.length;
        const dirs = this.dirs;
        const runs = findOpenArcRuns(this.hitT, radius, this.arcRuns);
        for (let r = 0; r < runs; r++) {
            const start = this.arcRuns[r * 2];
            const length = this.arcRuns[r * 2 + 1];
            gfx.moveTo(dirs[start * 2] * radiusPx, dirs[start * 2 + 1] * radiusPx);
            for (let k = 1; k < length; k++) {
                let i = start + k;
                if (i >= n) i -= n;
                gfx.lineTo(dirs[i * 2] * radiusPx, dirs[i * 2 + 1] * radiusPx);
            }
            gfx.stroke({ width, color, alpha });
        }
    }

    // ─── Lifecycle ──────────────────────────────────────────────────────

    isDead(): boolean {
        return this.wave.isDead();
    }

    /** Frees the arc (destroying a PIXI container also removes it from its parent). */
    destroy(): void {
        this.arcGraphics.destroy();
    }
}
