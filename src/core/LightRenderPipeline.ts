import * as PIXI from 'pixi.js';
import { viewBoundsFromPixels } from '../light/LightCulling.ts';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import type { DebugFlags } from './DebugFlags.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';
import { LightManager, LightUpdateStats } from '../light/LightManager.ts';
import { Light, DynamicLight } from '../light/Light.ts';
import { LightUtils } from '../utils/LightUtils.ts';

export class LightRenderPipeline implements LevelBound<Level, Player> {
    private player: Player | null = null;
    private lightRenderTime: number = 0;
    private raycastTime: number = 0;
    private lightmapScale = 1;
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

    // Mutable — replaced on every resize via setLightmapTexture()
    private lightmapTexture: PIXI.RenderTexture;

    constructor(
        renderer: PIXI.Renderer,
        tempLightmapContainer: PIXI.Container,
        lightmapTexture: PIXI.RenderTexture,
        transparentBgRect: PIXI.Graphics,
        playerLightPolygonMask: PIXI.Graphics,
        private readonly debug: DebugFlags,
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

    /**
     * Lightmap texture size relative to the viewport (1 = full size; the `?perf` overlay cycles 1 / 0.75 / 0.5).
     * StageLayers recreates the texture at that size; lights are drawn at zoom * scale so they still land on the
     * right pixels. Only the lightmap RenderTexture is affected, never a filter's resolution.
     */
    setLightmapScale(scale: number): void {
        this.lightmapScale = scale;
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
        // that origin, and the container scale maps them onto the lightmap (viewport-sized, or smaller
        // by lightmapScale: culling bounds below stay in viewport / zoom terms either way).
        const screenBounds = {
            left: cameraOffset.x,
            top: cameraOffset.y,
            right: cameraOffset.x + viewportWidth / scale,
            bottom: cameraOffset.y + viewportHeight / scale
        };

        this.tempLightmapContainer.scale.set(scale * this.lightmapScale);
        this.tempLightmapContainer.removeChildren();

        if (this.debug.onlyDisplayInPlayerView && this.player?.light) {
            this.renderPlayerViewModeLights(cameraOffset, screenBounds);
        } else {
            this.renderNormalLights(cameraOffset, screenBounds);
        }

        this.lightRenderTime = performance.now() - start;

        LightManager.instance.processPendingRemovals();
    }

    private renderPlayerViewModeLights(
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): void {
        if (!this.player?.light) return;

        // === PASS 1: Render player light (unmasked) ===
        const playerLight = this.player.light;
        LightUtils.renderLightsBatch(
            [playerLight],
            cameraOffset, screenBounds, this.tempLightmapContainer
        );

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

        // === PASS 2: Render overlapping non-player lights, masked to player's visible polygon ===
        const playerPos = playerLight.getPosition();
        const playerRadius = playerLight.radius;
        const polygon = playerLight.getPolygon();
        const overlappingLights = LightManager.instance.getAllLights().filter(light => {
            if (light.id === playerLight.id) return false;
            if (light instanceof DynamicLight && light.culled) return false; // stale polygon, off-screen
            const lp = light.getPosition();
            const dx = lp.x - playerPos.x;
            const dy = lp.y - playerPos.y;
            return (dx * dx + dy * dy) < (playerRadius + light.radius) * (playerRadius + light.radius);
        });

        if (overlappingLights.length > 0 && polygon.count >= 3) {
            this.drawScreenSpaceMask(polygon.buffer, polygon.count, cameraOffset);
            this.renderMaskedLights(overlappingLights, cameraOffset, screenBounds);
        }
    }

    private renderNormalLights(
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): void {
        LightUtils.renderLightsBatch(
            LightManager.instance.getAllLights(),
            cameraOffset, screenBounds, this.tempLightmapContainer
        );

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
