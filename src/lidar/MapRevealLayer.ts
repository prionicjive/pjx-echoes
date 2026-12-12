import * as PIXI from 'pixi.js';
import gsap from 'gsap';
import { Config } from '../config/Config';
import type { Point } from '../utils/types';
import type { ContourLoop } from '../utils/CaveContourUtils';
import { traceContourLoops, maxLoopDistancePx, traceCircle } from '../level/ContourPath';

/**
 * Glowy-borders-only map reveal. Draws the cave's rounded contour loops once (continuous closed
 * line+arc paths), as two static additive strokes (a steady one and a wider flash one), so there is no
 * per-frame geometry work. Lives in `worldContainer` (scales with camera zoom, goes through
 * Bloom/CRT) and never touches tile sprites or the lightmap.
 *
 * The pulse is a circular mask that grows from the origin to cover the whole cave while the flash
 * stroke fades out and the steady stroke settles to its resting alpha. The mask is traced as chords at
 * its full radius (`traceCircle`) and scaled down from there, so its leading edge stays round however
 * big the cave. Once the flash has faded to 0 its geometry is detached and cleared; once the wave is
 * done the mask goes too. GSAP tweens a plain proxy object (never a display object directly) and
 * everything is killed on clear().
 */
/** Border colours of one reveal: the Sentry reward uses `Config.MapReveal`'s, the last-Stalker clear its own red. */
export interface MapRevealStyle {
    readonly color: number;
    readonly flashColor: number;
}

/**
 * A reveal limited to a disc (the last-Stalker clear, owner play-test 2026-12-11): the borders within `radius` meters
 * of the origin light up as the wave passes them, at a steady `speed` m/s, and the rest of the cave stays dark.
 */
export interface MapRevealArea {
    readonly radius: number;
    readonly speed: number;
}

/** Smallest mask scale (a zero scale would give the mask a degenerate transform). */
const MIN_MASK_SCALE = 1e-4;

export class MapRevealLayer {
    private readonly steady = new PIXI.Graphics();
    private readonly flash = new PIXI.Graphics();
    private readonly maskGfx = new PIXI.Graphics();
    private readonly state = { wave: 0, flash: 0, steady: 0 };
    private timeline: gsap.core.Timeline | null = null;
    private revealed = false;
    private maxRadiusPx = 1;

    constructor(private readonly container: PIXI.Container) {
        this.steady.blendMode = 'add';
        this.flash.blendMode = 'add';
        this.container.visible = false;
    }

    /**
     * Builds the border geometry and plays the pulse. `originPx` is in world pixels. Once per cave per layer: the Sentry
     * reward and the last-Stalker clear each have their own (World), so both can play in one cave.
     */
    reveal(loops: readonly ContourLoop[], originPx: Point, style: MapRevealStyle = Config.MapReveal, area?: MapRevealArea): void {
        if (this.revealed) return;
        this.revealed = true;

        const C = Config.MapReveal;
        const ppm = Config.PixelsPerMeter;

        // Continuous closed paths (same helper as the wall rim); round joins fill any seam
        traceContourLoops(this.steady, loops, ppm);
        this.steady.stroke({ width: C.thickness, color: style.color, alpha: 1, join: 'round', cap: 'round' });

        // Same geometry again, wider and brighter, for the flash
        traceContourLoops(this.flash, loops, ppm);
        this.flash.stroke({ width: C.flashThickness, color: style.flashColor, alpha: 1, join: 'round', cap: 'round' });

        this.maxRadiusPx = maxLoopDistancePx(loops, originPx, ppm) + C.flashThickness;
        // An area smaller than the cave keeps its mask: only the disc stays revealed, its wave at a steady speed
        const limited = area !== undefined && area.radius * ppm < this.maxRadiusPx;
        if (limited) this.maxRadiusPx = area.radius * ppm;
        const wave = limited ? area.radius / area.speed : C.waveDuration;

        // Mask centered on the origin at its full radius, scaled by the wave tween (0 to 1)
        traceCircle(this.maskGfx, 0, 0, this.maxRadiusPx);
        this.maskGfx.fill(0xffffff);
        this.maskGfx.position.set(originPx.x, originPx.y);
        this.maskGfx.scale.set(MIN_MASK_SCALE);

        this.container.addChild(this.steady, this.flash, this.maskGfx);
        this.container.mask = this.maskGfx;
        this.container.visible = true;

        this.state.wave = 0;
        this.state.flash = 0;
        this.state.steady = 0;
        this.apply();

        this.timeline = gsap.timeline()
            .to(this.state, { wave: 1, duration: wave, ease: limited ? 'none' : 'power2.out', onUpdate: () => this.apply() }, 0)
            .to(this.state, { flash: C.flashAlpha, duration: wave * 0.35, ease: 'power1.out', onUpdate: () => this.apply() }, 0)
            .to(this.state, { steady: C.steadyAlpha, duration: wave * 0.5 + C.settleDuration, ease: 'power1.out', onUpdate: () => this.apply() }, 0)
            .to(this.state, { flash: 0, duration: C.flashFadeDuration, ease: 'power1.in', onUpdate: () => this.apply() }, wave * 0.35)
            .call(() => {
                // Flash faded to 0: drop its geometry rather than draw it at alpha 0 for the rest of the cave
                this.flash.removeFromParent();
                this.flash.clear();
            }, [], wave * 0.35 + C.flashFadeDuration)
            .call(() => {
                // Wave done: drop the stencil mask so the steady borders render unmasked from now on (a limited reveal
                // keeps it: it is what holds the reveal to its disc)
                if (limited) return;
                this.container.mask = null;
                this.maskGfx.removeFromParent();
                this.maskGfx.clear();
            }, [], wave);
    }

    private apply(): void {
        this.steady.alpha = this.state.steady;
        this.flash.alpha = this.state.flash;
        this.maskGfx.scale.set(Math.max(MIN_MASK_SCALE, this.state.wave));
    }

    /** Hides and empties the layer (level teardown). Safe to call repeatedly. */
    clear(): void {
        this.timeline?.kill();
        this.timeline = null;
        this.container.mask = null;
        this.container.removeChildren();
        this.steady.clear();
        this.flash.clear();
        this.maskGfx.clear();
        this.container.visible = false;
        this.revealed = false;
    }
}
