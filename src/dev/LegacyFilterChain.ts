import type { Filter } from 'pixi.js';
import { AdvancedBloomFilter, CRTFilter } from 'pixi-filters';
import { FiltersConfig } from '../config/FiltersConfig.ts';

/**
 * The original two-filter world chain (`AdvancedBloomFilter` then `CRTFilter`), kept ONLY so the `?perf`
 * overlay can A/B it against the merged `BloomCrtFilter` on a real device in the same session. It is created
 * lazily the first time "Fx split" is chosen, so normal play never constructs it.
 */
export class LegacyFilterChain {
    private readonly bloom: AdvancedBloomFilter;
    private readonly crt: CRTFilter;

    constructor() {
        this.crt = new CRTFilter({ ...FiltersConfig.crt });
        const { kernels, ...bloomOptions } = FiltersConfig.bloom;
        this.bloom = new AdvancedBloomFilter(bloomOptions);
        // Set after construction: the constructor path for custom kernels is overridden by the default blur/quality options
        this.bloom.kernels = [...kernels];
    }

    /** Applies a skin to both filters and returns the chain to install (only the enabled filters). */
    configure(
        bloom: { threshold: number; bloomScale: number },
        crtParams: object,
        bloomOn: boolean,
        crtOn: boolean,
    ): Filter[] {
        this.bloom.enabled = bloomOn;
        this.bloom.threshold = bloom.threshold;
        this.bloom.bloomScale = bloom.bloomScale;
        this.crt.enabled = crtOn;
        Object.assign(this.crt, crtParams);
        return [this.bloom, this.crt].filter(f => f.enabled);
    }

    /** Per-frame CRT noise re-seed (same as the merged filter's). */
    reseed(): void {
        if (this.crt.enabled) this.crt.seed = Math.random();
    }
}
