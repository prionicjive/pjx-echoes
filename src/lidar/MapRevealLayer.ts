import * as PIXI from 'pixi.js';
import gsap from 'gsap';
import { Config } from '../config/Config';
import type { Point } from '../utils/types';
import type { ContourLoop } from '../utils/CaveContourUtils';
import { traceContourLoops, maxLoopDistancePx } from '../level/ContourPath';

/**
 * Glowy-borders-only map reveal. Draws the cave's rounded contour loops once (continuous closed
 * line+arc paths), as two static additive strokes (a steady one and a wider flash one), so there is no
 * per-frame geometry work. Lives in `worldContainer` (scales with camera zoom, goes through
 * Bloom/CRT) and never touches tile sprites or the lightmap.
 *
 * The pulse is a circular mask that grows from the origin to cover the whole cave while the flash
 * stroke fades out and the steady stroke settles to its resting alpha. GSAP tweens a plain proxy
 * object (never a display object directly) and everything is killed on clear().
 */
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
        this.maskGfx.circle(0, 0, 1).fill(0xffffff);
        this.container.visible = false;
    }

    /** Builds the border geometry and plays the pulse. `originPx` is in world pixels. */
    reveal(loops: readonly ContourLoop[], originPx: Point): void {
        if (this.revealed) return;
        this.revealed = true;

        const C = Config.MapReveal;
        const ppm = Config.PixelsPerMeter;

        // DIAGNOSTIC (throwaway): `?mrarc=native` restores PIXI's own arc() to A/B the phone artifact
        const arcs = new URLSearchParams(window.location.search).get('mrarc') === 'native' ? 'native' : 'chords';

        // Continuous closed paths (same helper as the wall rim); round joins fill any seam
        traceContourLoops(this.steady, loops, ppm, arcs);
        this.steady.stroke({ width: C.thickness, color: C.color, alpha: 1, join: 'round', cap: 'round' });

        // Same geometry again, wider and brighter, for the flash
        traceContourLoops(this.flash, loops, ppm, arcs);
        this.flash.stroke({ width: C.flashThickness, color: C.flashColor, alpha: 1, join: 'round', cap: 'round' });

        this.maxRadiusPx = maxLoopDistancePx(loops, originPx, ppm) + C.flashThickness;

        // Mask centered on the origin, grown by the wave tween
        this.maskGfx.position.set(originPx.x, originPx.y);
        this.maskGfx.scale.set(0.001);

        this.container.addChild(this.steady, this.flash, this.maskGfx);
        this.container.mask = this.maskGfx;
        this.container.visible = true;

        this.state.wave = 0;
        this.state.flash = 0;
        this.state.steady = 0;
        this.apply();

        this.timeline = gsap.timeline()
            .to(this.state, { wave: 1, duration: C.waveDuration, ease: 'power2.out', onUpdate: () => this.apply() }, 0)
            .to(this.state, { flash: C.flashAlpha, duration: C.waveDuration * 0.35, ease: 'power1.out', onUpdate: () => this.apply() }, 0)
            .to(this.state, { steady: C.steadyAlpha, duration: C.waveDuration * 0.5 + C.settleDuration, ease: 'power1.out', onUpdate: () => this.apply() }, 0)
            .to(this.state, { flash: 0, duration: C.flashFadeDuration, ease: 'power1.in', onUpdate: () => this.apply() }, C.waveDuration * 0.35)
            .call(() => {
                // Wave done: drop the stencil mask so the steady borders render unmasked from now on
                this.container.mask = null;
                this.maskGfx.removeFromParent();
            }, [], C.waveDuration);
    }

    private apply(): void {
        this.steady.alpha = this.state.steady;
        this.flash.alpha = this.state.flash;
        this.maskGfx.scale.set(Math.max(0.001, this.state.wave * this.maxRadiusPx));
    }

    /** Hides and empties the layer (level teardown). Safe to call repeatedly. */
    clear(): void {
        this.timeline?.kill();
        this.timeline = null;
        this.container.mask = null;
        this.container.removeChildren();
        this.steady.clear();
        this.flash.clear();
        this.container.visible = false;
        this.revealed = false;
    }
}
