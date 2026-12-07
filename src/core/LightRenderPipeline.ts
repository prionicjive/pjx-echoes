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
    private readonly playerLightPolygonMask: PIXI.Graphics;
    /** Hardcore Mode: scratch list of the lights overlapping the player light (reused, never reallocated per frame). */
    private readonly overlappingLights: Light[] = [];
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
        playerLightPolygonMask: PIXI.Graphics,
        private readonly modes: ModeSettings,
    ) {
        this.renderer = renderer;
        this.tempLightmapContainer = tempLightmapContainer;
        this.lightmapTexture = lightmapTexture;
        this.transparentBgRect = transparentBgRect;
        this.playerLightPolygonMask = playerLightPolygonMask;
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
            if (this.player?.light) this.renderPlayerViewModeLights(cameraOffset, screenBounds);
            else this.clearLightmap();
        } else {
            this.renderNormalLights(cameraOffset, screenBounds);
        }

        this.lightRenderTime = performance.now() - start;

        LightManager.instance.processPendingRemovals();
    }

    /**
     * Hardcore Mode lightmap: normal play's lights, but only inside the player's view. Non-player lights overlapping
     * the player light are drawn at full strength, clipped to the player's polygon. Then an `'erase'` sprite
     * (`GraphicsUtils.getLightVisibilityEraserTexture`) keeps them whole out to 60% of the player light's radius and
     * fades them to 0 at the radius, along the curve entities fade on (`HardcoreMask.lightVisibility`). Then the
     * player light is drawn over them (normal blend and on top, as in normal play, where the player spawns last).
     * Entities (via `LightFalloffFilter`) and other lights therefore vanish at the same edge. Reuses this frame's
     * polygons (no extra raycast) and allocates nothing beyond what normal play's `getAllLights()` /
     * `getPosition()` already do (the overlap list is a reused scratch array).
     */
    private renderPlayerViewModeLights(
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): void {
        if (!this.player?.light) return;
        const playerLight = this.player.light;
        this.hardcorePeak = lightmapPeak(playerLight.sprite.alpha); // Light.update() already ran this frame
        let drawn = 0;

        this.renderer.render({
            container: this.transparentBgRect,
            target: this.lightmapTexture,
            clear: true
        });

        // === PASS 1: non-player lights overlapping the player light, clipped to its polygon, faded out at its edge ===
        const playerPos = playerLight.getPosition();
        const playerRadius = playerLight.radius;
        const polygon = playerLight.getPolygon();
        const overlapping = this.overlappingLights;
        overlapping.length = 0;
        const lights = LightManager.instance.getAllLights();
        for (let i = 0; i < lights.length; i++) {
            const light = lights[i];
            if (light.id === playerLight.id) continue;
            if (light instanceof DynamicLight && light.culled) continue; // stale polygon, off-screen
            const lp = light.getPosition();
            const dx = lp.x - playerPos.x;
            const dy = lp.y - playerPos.y;
            const reach = playerRadius + light.radius;
            if (dx * dx + dy * dy < reach * reach) overlapping.push(light);
        }

        if (overlapping.length > 0 && polygon.count >= 3) {
            this.drawScreenSpaceMask(polygon.buffer, polygon.count, cameraOffset);
            this.renderMaskedLights(overlapping, cameraOffset, screenBounds);
            // Off-screen lights add nothing; the polygon mask Graphics is the one extra child
            drawn += (this.tempLightmapContainer.children.length - 1) >> 1;
            this.eraseOutsidePlayerView(playerPos, playerRadius, cameraOffset);
        }
        overlapping.length = 0; // drop the refs until next frame

        // === PASS 2: the player light (normal blend over the other lights, as in normal play; clipped to its own polygon) ===
        this.tempLightmapContainer.removeChildren();
        LightUtils.renderLight(playerLight, cameraOffset, screenBounds, this.tempLightmapContainer);
        this.drawnLights = drawn + (this.tempLightmapContainer.children.length >> 1);
        this.renderer.render({
            container: this.tempLightmapContainer,
            target: this.lightmapTexture,
            clear: false
        });
    }

    /** Multiplies what is already in the lightmap by `HardcoreMask.lightVisibility` (1 out to 60% of the player light's radius, 0 at it and beyond). */
    private eraseOutsidePlayerView(
        playerPos: { x: number; y: number },
        playerRadius: number,
        cameraOffset: { x: number; y: number }
    ): void {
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

        this.tempLightmapContainer.removeChildren();
        this.tempLightmapContainer.addChild(eraser);
        this.renderer.render({
            container: this.tempLightmapContainer,
            target: this.lightmapTexture,
            clear: false
        });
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

        this.renderer.render({
            container: this.transparentBgRect,
            target: this.lightmapTexture,
            clear: true
        });
        this.renderer.render({
            container: this.tempLightmapContainer,
            target: this.lightmapTexture,
            clear: false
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

    private drawScreenSpaceMask(
        buffer: Float32Array,
        count: number,
        cameraOffset: { x: number; y: number }
    ): void {
        const ppm = Config.PixelsPerMeter;

        this.playerLightPolygonMask.clear();
        this.playerLightPolygonMask.moveTo(
            buffer[0] * ppm - cameraOffset.x,
            buffer[1] * ppm - cameraOffset.y
        );
        for (let i = 1; i < count; i++) {
            this.playerLightPolygonMask.lineTo(
                buffer[i * 2] * ppm - cameraOffset.x,
                buffer[i * 2 + 1] * ppm - cameraOffset.y
            );
        }
        this.playerLightPolygonMask.closePath();
        this.playerLightPolygonMask.fill({ color: 0xffffff, alpha: 1 });

        this.tempLightmapContainer.removeChildren();
        this.tempLightmapContainer.addChild(this.playerLightPolygonMask);
        this.tempLightmapContainer.mask = this.playerLightPolygonMask;
    }

    private renderMaskedLights(
        overlappingLights: Light[],
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): void {
        LightUtils.renderLightsBatch(
            overlappingLights,
            cameraOffset, screenBounds, this.tempLightmapContainer
        );
        this.renderer.render({
            container: this.tempLightmapContainer,
            target: this.lightmapTexture,
            clear: false
        });

        this.tempLightmapContainer.mask = null;
    }
}
