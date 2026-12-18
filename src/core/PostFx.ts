import { Rectangle } from 'pixi.js';
import type * as PIXI from 'pixi.js';
import { FiltersConfig } from '../config/FiltersConfig';
import type { SkinPreset } from '../config/SkinsConfig';
import type { DebugOverlay } from '../dev/DebugOverlay.ts';
import { BloomCrtFilter } from './BloomCrtFilter.ts';

/**
 * Fixed `filterArea` for the world filter, in the world container's local pixels: far larger than any cave or zoom,
 * so after PIXI clips it to the viewport (`clipToViewport`, on by default) the filter covers exactly the screen, the
 * same area its automatic bounds gave (the viewport-sized lightmap is always inside them). Setting it skips PIXI's
 * per-frame bounds walk over every wall, glow chunk and particle (#94). Never reallocated, never updated.
 */
const WORLD_FILTER_HALF_SIZE = 1e6;
const WORLD_FILTER_AREA = new Rectangle(
    -WORLD_FILTER_HALF_SIZE, -WORLD_FILTER_HALF_SIZE, 2 * WORLD_FILTER_HALF_SIZE, 2 * WORLD_FILTER_HALF_SIZE,
);

/**
 * World post-processing: the single Bloom + CRT filter on the world container, the skin's filter look and the
 * `?debug` Bloom / CRT / Bloom half-full A/B toggles. The filter's own `resolution` is never touched (it stays 1;
 * lowering it would soften the whole world, see CLAUDE.md Gotchas); half-res bloom only shrinks the filter's
 * private blur textures via `setBlurResolution`.
 */
export class PostFx {
    private readonly fx: BloomCrtFilter;
    /** The skin's CRT grain amplitude, before the Stalker presence boost (#143). */
    private baseNoise: number = FiltersConfig.crt.noise;
    private noiseBoost = 0;

    constructor(private readonly target: PIXI.Container, private readonly overlay: DebugOverlay | null) {
        // Bloom + CRT as ONE filter (see BloomCrtFilter): two chained filters cost an extra full-resolution pass
        const { kernels, halfRes, halfKernels, halfPixelSize, ...bloomOptions } = FiltersConfig.bloom;
        this.fx = new BloomCrtFilter({ ...bloomOptions, ...FiltersConfig.crt, kernels });
        if (halfRes) this.fx.setBlurResolution(2, halfKernels, halfPixelSize);

        // Apply bloom and CRT to the world (We might not want any of this on UI layer)
        target.filters = [this.fx];
        target.filterArea = WORLD_FILTER_AREA;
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
        fx.bloomScale = bloom.bloomScale;
        fx.hueSafe = !(this.overlay?.bloomClamp ?? false); // `?debug` Clip A/B
        // `?debug` Bloom full/half A/B; without `?debug` the config decides (set once at construction)
        if (this.overlay) {
            const half = this.overlay.bloomHalf;
            const { halfKernels, halfPixelSize, kernels } = FiltersConfig.bloom;
            if (half) fx.setBlurResolution(2, halfKernels, halfPixelSize);
            else fx.setBlurResolution(1, kernels);
        }
        Object.assign(fx, crtParams);
        this.baseNoise = crtParams.noise;
        fx.noise = this.baseNoise + this.noiseBoost;
        this.target.filters = fx.enabled ? [fx] : [];
    }

    /**
     * Per frame: extra CRT grain amplitude on top of the skin's (#143, the Stalker presence). Only the existing
     * `noise` uniform moves: no new uniform or pass.
     */
    setNoiseBoost(boost: number): void {
        if (boost === this.noiseBoost) return;
        this.noiseBoost = boost;
        this.fx.noise = this.baseNoise + boost;
    }

    /** Per frame: the critical-light drain (#255), 0..1 each; only the `uDrain` uniform moves. */
    setDrain(saturation: number, darken: number): void {
        this.fx.setDrain(saturation, darken);
    }

    /** Per frame: re-seeds the CRT noise (only while the CRT half is on). */
    reseedNoise(): void {
        if (this.fx.crtEnabled) this.fx.seed = Math.random();
    }
}
