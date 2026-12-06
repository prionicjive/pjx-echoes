import { Rectangle } from 'pixi.js';
import type * as PIXI from 'pixi.js';
import { Config } from '../config/Config.ts';
import type { Point } from '../utils/types.ts';
import { lightFilterArea, type ViewRect } from './HardcoreMask.ts';
import { LightFalloffFilter } from './LightFalloffFilter.ts';

/**
 * Hardcore Mode's player-view mask on the entity layers (`StageLayers.entityContainerGroup`): a
 * `LightFalloffFilter` reading the lightmap, so entities fade with the player light. The filter samples the
 * lightmap the pipeline already rendered that frame; the only per-frame step is `clipToLight()`, which limits the
 * filter to the player light's box. Off = no filter on the group at all (no extra render pass). LIDAR and the
 * Sentry map reveal are siblings of the group and stay unmasked.
 */
export class MaskingSystem {
    private filter: LightFalloffFilter | null = null;
    private enabled = false;
    /** The group's `filterArea` while clipped (written in place every frame, never reallocated). */
    private readonly area = new Rectangle();
    private readonly view: ViewRect = { left: 0, top: 0, right: 0, bottom: 0 };

    constructor(
        private readonly entityContainerGroup: PIXI.Container,
        private readonly lightmapSprite: PIXI.Sprite,
        /** The player light's current lightmap peak (`LightRenderPipeline.getHardcorePeak`). */
        private readonly peak: () => number,
    ) {}

    /** On a Hardcore Mode change (and once at start). The filter is built on first use and kept for the page. */
    setEnabled(on: boolean): void {
        this.enabled = on;
        if (!on) {
            // Never enabled: leave the group untouched. Otherwise an empty list removes PIXI's filter effect
            // from the group entirely (no extra render pass)
            if (this.filter) {
                this.entityContainerGroup.filters = [];
                this.entityContainerGroup.filterArea = undefined;
            }
            return;
        }
        this.filter ??= new LightFalloffFilter(this.lightmapSprite, this.peak);
        this.entityContainerGroup.filters = this.filter;
    }

    /**
     * Every frame, after the lightmap is drawn: limits the filter to the player light's box (`lightFilterArea`).
     * The Hardcore lightmap is black outside it, so PIXI no longer walks the entity tree for bounds or renders and
     * shades the whole screen for a mask that hides everything outside the light. With no light, or a box off the
     * view, the group falls back to automatic bounds: still fully masked, only slower.
     * `cameraOffset` / viewport / `scale` are the values `LightRenderPipeline.updateAndRenderLights` drew with.
     */
    clipToLight(
        light: { readonly radius: number; getPosition(): Point } | null | undefined,
        cameraOffset: { x: number; y: number },
        viewportWidth: number,
        viewportHeight: number,
        scale: number,
    ): void {
        if (!this.enabled) return;
        let clipped = false;
        if (light) {
            const view = this.view;
            view.left = cameraOffset.x;
            view.top = cameraOffset.y;
            view.right = cameraOffset.x + viewportWidth / scale;
            view.bottom = cameraOffset.y + viewportHeight / scale;
            const pos = light.getPosition();
            clipped = lightFilterArea(pos.x, pos.y, light.radius, Config.PixelsPerMeter, view, this.area);
        }
        // PIXI reads filterArea at render time; undefined = automatic bounds
        this.entityContainerGroup.filterArea = clipped ? this.area : undefined;
    }
}
