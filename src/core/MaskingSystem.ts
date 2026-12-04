import type * as PIXI from 'pixi.js';
import { LightFalloffFilter } from './LightFalloffFilter.ts';

/**
 * Hardcore Mode's player-view mask on the entity layers (`StageLayers.entityContainerGroup`): a
 * `LightFalloffFilter` reading the lightmap, so entities fade with the player light. Nothing runs per frame:
 * the filter samples the lightmap the pipeline already rendered that frame. Off = no filter on the group at
 * all (no extra render pass). LIDAR and the Sentry map reveal are siblings of the group and stay unmasked.
 */
export class MaskingSystem {
    private filter: LightFalloffFilter | null = null;

    constructor(
        private readonly entityContainerGroup: PIXI.Container,
        private readonly lightmapSprite: PIXI.Sprite,
        /** The player light's current lightmap peak (`LightRenderPipeline.getHardcorePeak`). */
        private readonly peak: () => number,
    ) {}

    /** On a Hardcore Mode change (and once at start). The filter is built on first use and kept for the page. */
    setEnabled(on: boolean): void {
        if (!on) {
            // Never enabled: leave the group untouched. Otherwise an empty list removes PIXI's filter effect
            // from the group entirely (no extra render pass)
            if (this.filter) this.entityContainerGroup.filters = [];
            return;
        }
        this.filter ??= new LightFalloffFilter(this.lightmapSprite, this.peak);
        this.entityContainerGroup.filters = this.filter;
    }
}
