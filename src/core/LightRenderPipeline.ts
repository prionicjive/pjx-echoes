import * as PIXI from 'pixi.js';
import { viewBoundsFromPixels } from '../light/LightCulling.ts';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import type { ModeSettings } from '../storage/ModeSettings.ts';
import { GraphicsUtils } from '../utils/GraphicsUtils.ts';
import { lightmapPeak } from './HardcoreMask.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';
import { LightManager, LightUpdateStats } from '../light/LightManager.ts';
import { Light, DynamicLight } from '../light/Light.ts';
import { LightUtils } from '../utils/LightUtils.ts';
import { lightFanIndices, writeLightFanPositions } from '../utils/LightPolygon.ts';

export class LightRenderPipeline implements LevelBound<Level, Player> {
    private player: Player | null = null;
    private lightRenderTime: number = 0;
    private raycastTime: number = 0;
    private lightUpdateStats: LightUpdateStats = {
        activeLightCount: 0,
        culledLightCount: 0,
        avgSegmentsPerLight: 0,
        maxSegmentsPerLight: 0,
        totalRaySegmentTests: 0,
    };

    private readonly renderer: PIXI.Renderer;
    private readonly tempLightmapContainer: PIXI.Container;
    private readonly transparentBgRect: PIXI.Graphics;
    /** Hardcore Mode: the player light's polygon as a fan mesh in lightmap space, the clip for the other lights (built on first use). */
    private playerViewMask: PIXI.Mesh<PIXI.MeshGeometry, PIXI.Shader> | null = null;
    /** Hardcore Mode: holds the non-player lights clipped to `playerViewMask` (page-lifetime). */
    private readonly playerViewGroup = new PIXI.Container();
    /** Hardcore Mode: fades the non-player light out toward the player light's edge (built on first use). */
    private visibilityEraser: PIXI.Sprite | null = null;
    /** Hardcore Mode: the player light's lightmap peak this frame (`LightFalloffFilter` normalises by it). */
    private hardcorePeak = lightmapPeak(1);
    /** Lights drawn into the lightmap last frame (`?debug` counter). */
    private drawnLights = 0;
    /**
     * Normal play: the lights whose sprite and mask are children of `tempLightmapContainer`, in draw order. They stay
     * attached across frames, so PIXI rebuilds the lightmap's draw list only when this set changes (#93), not every
     * frame. Emptied whenever Hardcore Mode or a teardown changes the container's children.
     */
    private readonly attachedLights: Light[] = [];
    /** Normal play: this frame's on-screen lights (scratch, reused). */
    private readonly onScreenLights: Light[] = [];

    // Mutable — replaced on every resize via setLightmapTexture()
    private lightmapTexture: PIXI.RenderTexture;

    constructor(
        renderer: PIXI.Renderer,
        tempLightmapContainer: PIXI.Container,
        lightmapTexture: PIXI.RenderTexture,
        transparentBgRect: PIXI.Graphics,
        private readonly modes: ModeSettings,
    ) {
        this.renderer = renderer;
        this.tempLightmapContainer = tempLightmapContainer;
        this.lightmapTexture = lightmapTexture;
        this.transparentBgRect = transparentBgRect;
    }

    attach({ player }: LevelSession<Level, Player>): void {
        this.player = player;
    }

    detach(): void {
        this.player = null;
    }

    /** Called (via StageLayers.onLightmapChanged) whenever the lightmap texture is recreated. */
    setLightmapTexture(texture: PIXI.RenderTexture): void {
        this.lightmapTexture = texture;
    }

    getLightRenderTime(): number {
        return this.lightRenderTime;
    }

    getRaycastTime(): number {
        return this.raycastTime;
    }

    getLightUpdateStats(): LightUpdateStats {
        return this.lightUpdateStats;
    }

    /** Lights drawn into the lightmap last frame (`?debug` counter). */
    getDrawnLightCount(): number {
        return this.drawnLights;
    }

    /** The player light's lightmap peak on the last Hardcore frame (`HardcoreMask.lightmapPeak`). */
    getHardcorePeak(): number {
        return this.hardcorePeak;
    }

    /**
     * Empties the lightmap. Hardcore Mode uses it when there is nothing to see by: no player light, or the
     * `?debug` Lights toggle skipping `updateAndRenderLights` (the entity filter would otherwise read a stale frame).
     */
    clearLightmap(): void {
        this.drawnLights = 0;
        this.renderer.render({
            container: this.transparentBgRect,
            target: this.lightmapTexture,
            clear: true
        });
    }

    updateAndRenderLights(
        cameraOffset: { x: number; y: number },
        viewportWidth: number,
        viewportHeight: number,
        scale: number = 1
    ): void {
        const raycastStart = performance.now();
        // Visible world rectangle in meters (viewport / zoom), so culling holds across 0.6x-2.0x zoom
        const viewBounds = viewBoundsFromPixels(
            cameraOffset.x, cameraOffset.y,
            cameraOffset.x + viewportWidth / scale, cameraOffset.y + viewportHeight / scale,
            Config.PixelsPerMeter
        );
        LightManager.instance.update(viewBounds);
        this.raycastTime = performance.now() - raycastStart;
        this.lightUpdateStats = LightManager.instance.getUpdateStats();

        const start = performance.now();

        // cameraOffset is the visible area's top-left in world pixels; the visible area spans
        // viewport / scale world pixels. Lights are positioned in (unscaled) world px relative to
        // that origin, and the container scale maps them onto the viewport-sized lightmap.
        const screenBounds = {
            left: cameraOffset.x,
            top: cameraOffset.y,
            right: cameraOffset.x + viewportWidth / scale,
            bottom: cameraOffset.y + viewportHeight / scale
        };

        this.tempLightmapContainer.scale.set(scale);

        if (this.modes.hardcore) {
            this.attachedLights.length = 0;
            this.tempLightmapContainer.removeChildren();
            // Without a player light nothing is visible in Hardcore Mode (never fall back to every light)
            if (this.player?.light) {
                this.renderPlayerViewLights(cameraOffset, screenBounds);
            }
            else this.clearLightmap();
        } else {
            this.renderNormalLights(cameraOffset, screenBounds);
        }

        this.lightRenderTime = performance.now() - start;

        LightManager.instance.processPendingRemovals();
    }

    /**
     * Hardcore Mode lightmap in one render pass (#98). Same draw order as before: non-player lights overlapping the
     * player light, clipped to its polygon (`playerViewMask`, a fan mesh: no triangulation); then the `'erase'`
     * sprite that fades them out toward the player light's edge (`HardcoreMask.lightVisibility`); then the player
     * light on top. Four passes into the lightmap became one, and each pass made a tile-based GPU load and store the
     * whole lightmap.
     */
    private renderPlayerViewLights(
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): void {
        const playerLight = this.player!.light!;
        this.hardcorePeak = lightmapPeak(playerLight.sprite.alpha); // Light.update() already ran this frame
        const container = this.tempLightmapContainer;
        const group = this.playerViewGroup;
        group.removeChildren();

        const playerPos = playerLight.getPosition();
        const playerRadius = playerLight.radius;
        const polygon = playerLight.getPolygon();
        let drawn = 0;
        if (polygon.count >= 3) {
            const lights = LightManager.instance.getAllLights();
            for (let i = 0; i < lights.length; i++) {
                const light = lights[i];
                if (light.id === playerLight.id) continue;
                if (light instanceof DynamicLight && light.culled) continue; // off-screen: its polygon is empty (count 0)
                const lp = light.getPosition();
                const dx = lp.x - playerPos.x;
                const dy = lp.y - playerPos.y;
                const reach = playerRadius + light.radius;
                if (dx * dx + dy * dy >= reach * reach) continue;
                if (LightUtils.prepareLight(light, cameraOffset, screenBounds)) {
                    group.addChild(light.sprite, light.mask);
                    drawn++;
                }
            }
        }
        if (drawn > 0) {
            const mask = this.updatePlayerViewMask(playerLight, polygon.buffer, polygon.count, cameraOffset);
            group.mask = mask;
            container.addChild(mask, group, this.placeEraser(playerPos, playerRadius, cameraOffset));
        } else {
            group.mask = null;
        }

        if (LightUtils.prepareLight(playerLight, cameraOffset, screenBounds)) {
            container.addChild(playerLight.sprite, playerLight.mask);
            drawn++;
        }
        this.drawnLights = drawn;
        this.renderer.render({
            container,
            target: this.lightmapTexture,
            clear: true
        });
    }

    /** The player light's polygon as a fan mesh in lightmap space (positions relative to the player light). */
    private updatePlayerViewMask(
        playerLight: Light,
        buffer: Float32Array,
        count: number,
        cameraOffset: { x: number; y: number }
    ): PIXI.Mesh<PIXI.MeshGeometry, PIXI.Shader> {
        const numRays = playerLight.options.numRays;
        let mask = this.playerViewMask;
        if (!mask || mask.geometry.positions.length !== (numRays + 1) * 2) {
            if (mask) {
                const old = mask.geometry;
                mask.destroy();
                old.destroy();
            }
            const positions = new Float32Array((numRays + 1) * 2);
            mask = new PIXI.Mesh({
                geometry: new PIXI.MeshGeometry({
                    positions,
                    uvs: new Float32Array(positions.length),
                    indices: lightFanIndices(numRays),
                    shrinkBuffersToFit: true,
                }),
                texture: PIXI.Texture.WHITE,
            });
            mask.geometry.batchMode = 'no-batch';
            this.playerViewMask = mask;
        }
        const ppm = Config.PixelsPerMeter;
        const pos = playerLight.getPosition();
        writeLightFanPositions(buffer, count, pos.x, pos.y, ppm, mask.geometry.positions);
        mask.geometry.getBuffer('aPosition').update();
        mask.position.set(pos.x * ppm - cameraOffset.x, pos.y * ppm - cameraOffset.y);
        return mask;
    }

    /** The Hardcore `'erase'` sprite over the player light (built on first use). */
    private placeEraser(
        playerPos: { x: number; y: number },
        playerRadius: number,
        cameraOffset: { x: number; y: number }
    ): PIXI.Sprite {
        let eraser = this.visibilityEraser;
        if (!eraser) {
            eraser = new PIXI.Sprite(GraphicsUtils.getLightVisibilityEraserTexture());
            eraser.anchor.set(0.5);
            eraser.blendMode = 'erase';
            this.visibilityEraser = eraser;
        }
        const ppm = Config.PixelsPerMeter;
        eraser.position.set(playerPos.x * ppm - cameraOffset.x, playerPos.y * ppm - cameraOffset.y);
        eraser.width = eraser.height = playerRadius * 2 * ppm;
        return eraser;
    }

    private renderNormalLights(
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): void {
        const onScreen = this.onScreenLights;
        onScreen.length = 0;
        const lights = LightManager.instance.getAllLights();
        for (let i = 0; i < lights.length; i++) {
            if (LightUtils.prepareLight(lights[i], cameraOffset, screenBounds)) onScreen.push(lights[i]);
        }
        this.syncAttachedLights(onScreen);
        this.drawnLights = onScreen.length;
        onScreen.length = 0; // drop the refs until next frame

        // One pass: clearing in the same render saves a full-lightmap load and store on tile-based GPUs (#98)
        this.renderer.render({
            container: this.tempLightmapContainer,
            target: this.lightmapTexture,
            clear: true
        });
    }

    /**
     * Makes `tempLightmapContainer` hold exactly `lights` (each light's sprite, then its mask, in order). Touches the
     * children only when the list differs from last frame's, or something else (a teardown, a destroyed light)
     * changed them: adding or removing a child makes PIXI rebuild the container's whole draw list.
     */
    private syncAttachedLights(lights: Light[]): void {
        const attached = this.attachedLights;
        const container = this.tempLightmapContainer;
        let same = attached.length === lights.length && container.children.length === lights.length * 2;
        for (let i = 0; same && i < lights.length; i++) {
            same = attached[i] === lights[i] && container.children[i * 2] === lights[i].sprite;
        }
        if (same) return;

        container.removeChildren();
        attached.length = 0;
        for (let i = 0; i < lights.length; i++) {
            container.addChild(lights[i].sprite, lights[i].mask);
            attached.push(lights[i]);
        }
    }
}
