import type * as PIXI from 'pixi.js';
import { FiltersConfig } from '../config/FiltersConfig';
import type { SkinPreset } from '../config/SkinsConfig';
import type { DebugOverlay } from '../dev/DebugOverlay.ts';
import { BloomCrtFilter } from './BloomCrtFilter.ts';

/**
 * World post-processing: the single Bloom + CRT filter on the world container, the skin's filter look and the
 * `?debug` Bloom / CRT / Bloom half-full A/B toggles. The filter's own `resolution` is never touched (it stays 1;
 * lowering it would soften the whole world, see CLAUDE.md Gotchas); half-res bloom only shrinks the filter's
 * private blur textures via `setBlurResolution`.
 */
export class PostFx {
    private readonly fx: BloomCrtFilter;

    constructor(private readonly target: PIXI.Container, private readonly overlay: DebugOverlay | null) {
        // Bloom + CRT as ONE filter (see BloomCrtFilter): two chained filters cost an extra full-resolution pass
        const { kernels, halfRes, halfKernels, halfPixelSize, softKnee: _softKnee, ...bloomOptions } = FiltersConfig.bloom;
        this.fx = new BloomCrtFilter({ ...bloomOptions, ...FiltersConfig.crt, kernels });
        if (halfRes) this.fx.setBlurResolution(2, halfKernels, halfPixelSize);

        // Apply bloom and CRT to the world (We might not want any of this on UI layer)
        target.filters = [this.fx];
    }

    /**
     * Applies a skin's post-processing look. Only live-mutable properties are touched:
     * bloom kernels are fixed at construction (see FiltersConfig).
     * PIXI ignores a filter's `enabled` flag inside a chain (it only skips the pass when every filter is
     * off), so the chain itself holds only enabled filters. No enabled filter = no filter pass.
     */
    applySkin(skin: SkinPreset): void {
        const { bloom, crt } = skin;
        const { enabled, ...crtParams } = crt;
        // `?debug` A/B toggles override the skin, so cycling skins can't silently undo them
        const bloomOn = bloom.enabled && (this.overlay?.bloomOn ?? true);
        const crtOn = enabled && (this.overlay?.crtOn ?? true);

        const fx = this.fx;
        fx.bloomEnabled = bloomOn;
        fx.crtEnabled = crtOn;
        fx.enabled = bloomOn || crtOn;
        fx.threshold = bloom.threshold;
        fx.knee = this.overlay?.bloomSoftKnee ? FiltersConfig.bloom.softKnee : FiltersConfig.bloom.knee;
        fx.bloomScale = bloom.bloomScale;
        // `?debug` Bloom full/half A/B; without `?debug` the config decides (set once at construction)
        if (this.overlay) {
            const half = this.overlay.bloomHalf;
            const { halfKernels, halfPixelSize, kernels } = FiltersConfig.bloom;
            if (half) fx.setBlurResolution(2, halfKernels, halfPixelSize);
            else fx.setBlurResolution(1, kernels);
        }
        Object.assign(fx, crtParams);
        this.target.filters = fx.enabled ? [fx] : [];
    }

    /** Per frame: re-seeds the CRT noise (only while the CRT half is on). */
    reseedNoise(): void {
        if (this.fx.crtEnabled) this.fx.seed = Math.random();
    }
}
