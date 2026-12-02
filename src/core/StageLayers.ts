import * as PIXI from 'pixi.js';
import { Config } from '../config/Config.ts';
import type { PerfOverlay, PerfToggle } from '../dev/PerfOverlay.ts';
import type { LevelContainers } from '../level/Level.ts';
import { Emitter, type Unsubscribe } from './Emitter.ts';

/**
 * Trailing debounce for the lightmap rebuild after window resizes (the renderer itself resizes on every event, so
 * the canvas always fills the window and pointer coordinates stay canvas pixels). The rebuild re-reads the window
 * size, which also catches the late final size iOS reports after a rotation.
 */
const RESIZE_DEBOUNCE_MS = 150;
/** Max wait for the lightmap rebuild during a continuous resize (desktop drag), so a newly exposed edge gets lit while dragging. */
const RESIZE_MAX_WAIT_MS = 150;

/** A recreated lightmap texture and the `?perf` lightmap scale it was built at (1 in normal play). */
export interface LightmapChange {
    texture: PIXI.RenderTexture;
    scale: number;
}

/**
 * The PIXI stage: every container and its render order, the lightmap RenderTexture + sprite, the player-view
 * mask Graphics, the debug text, the window resize (lightmap rebuild debounced) and the `?perf` Layer / Lights / Lightmap-scale
 * toggles. Containers are created once and live for the page; `attach()` / `detach()` (the `stage` lifecycle
 * step) only add them to and remove them from the stage.
 */
export class StageLayers {
    readonly worldContainer = new PIXI.Container(); // Added to stage directly
    readonly lightsContainer = new PIXI.Container(); // Here and below are added to the world container
    readonly levelGeometryContainer = new PIXI.Container();
    readonly wallsContainer = new PIXI.Container(); // Rounded cave rock fill, above the lightmap so it clips light at the contour
    readonly preEntitiesContainer = new PIXI.Container();
    readonly entitiesContainer = new PIXI.Container();
    readonly postEntitiesContainer = new PIXI.Container();
    readonly mapRevealContainer = new PIXI.Container(); // Glowy cave borders after the Sentry reward
    readonly lidarContainer = new PIXI.Container();
    readonly uiContainer = new PIXI.Container(); // Added lastly to the stage directly

    // Scratch container never added anywhere: lights are rendered into it, then into the lightmap texture
    readonly tempLightmapContainer = new PIXI.Container();

    // Player view mode masking (passed to MaskingSystem / LightRenderPipeline)
    readonly entityContainerGroup = new PIXI.Container(); // Groups pre/main/post entity containers for unified masking
    readonly playerViewMask = new PIXI.Graphics();
    readonly playerLightPolygonMask = new PIXI.Graphics();

    readonly debugText: PIXI.Text;

    // Lightmap used for our render-to-texture'ing and post processing of lights
    private _lightmapTexture!: PIXI.RenderTexture;
    readonly lightmapSprite: PIXI.Sprite;
    readonly transparentBgRect: PIXI.Graphics;

    /** Mutated in place on resize, so the camera's per-frame viewport read allocates nothing. */
    private readonly viewportSize: { width: number; height: number };

    private readonly resized = new Emitter();
    private readonly lightmapChanged = new Emitter<LightmapChange>();
    private resizeTimer: ReturnType<typeof setTimeout> | null = null;
    /** Viewport size the current lightmap was built for (a resize rebuild at that same size is skipped). */
    private lightmapBuiltFor: { width: number; height: number };
    /** When the oldest resize not yet covered by a lightmap rebuild happened (null = none pending). */
    private resizePendingSince: number | null = null;

    constructor(private readonly app: PIXI.Application, private readonly perf: PerfOverlay | null) {
        const width = window.innerWidth;
        const height = window.innerHeight;
        // A resize during asset loading (before this listener existed) left the renderer at the old size
        if (app.renderer.width !== width || app.renderer.height !== height) app.renderer.resize(width, height);
        this.viewportSize = { width, height };

        // Set up basic lightmap-related things
        // This doesn't get added to the world, it is just used for rendering lights to a texture
        this._lightmapTexture = PIXI.RenderTexture.create({ width: width, height: height });
        this.lightmapBuiltFor = { width, height };

        this.lightmapSprite = new PIXI.Sprite(this._lightmapTexture);
        this.lightmapSprite.blendMode = 'add'; // Additive blending for highly saturated lights
        this.lightmapSprite.width = width; // Make sure the lightmap sprite is as big as the screen
        this.lightmapSprite.height = height;
        this.lightmapSprite.alpha = 1;

        // Set up helper background rects
        this.transparentBgRect = new PIXI.Graphics();
        this.transparentBgRect.rect(0, 0, width, height);
        this.transparentBgRect.fill({color: 0x000000, alpha: 0.0});

        this.debugText = new PIXI.Text({
            style: {
                fontFamily: 'UbuntuMono', // or any system font
                fontSize: 16,
                fill: 0xffffff,
                dropShadow: {
                    color: 0x000000,
                    blur: 4,
                    angle: 0,
                    distance: 2,
                    alpha: 1
                }
            }
        });
        // Top-left with padding, pushed below the HUD's depth label / button row
        this.debugText.position.set(10, Config.Hud.debugTextOffsetY);

        // Lives for the page, like the World that owns this
        window.addEventListener('resize', () => this.onWindowResize());
    }

    /** The current lightmap texture (replaced on every resize and `?perf` lightmap-scale change). */
    get lightmapTexture(): PIXI.RenderTexture {
        return this._lightmapTexture;
    }

    /** Viewport size in pixels (stable object, updated in place on resize). */
    viewport(): { readonly width: number; readonly height: number } {
        return this.viewportSize;
    }

    /** The containers a level builds into (`LevelDeps.containers`). */
    levelContainers(): LevelContainers {
        return {
            levelGeometryContainer: this.levelGeometryContainer,
            wallsContainer: this.wallsContainer,
            preEntitiesContainer: this.preEntitiesContainer,
            entitiesContainer: this.entitiesContainer,
            postEntitiesContainer: this.postEntitiesContainer,
        };
    }

    /** Whenever a window resize changed the size (renderer + viewport already resized): on the event itself, or when the debounced lightmap rebuild finds a late size. */
    onResized(cb: () => void): Unsubscribe {
        return this.resized.on(cb);
    }

    /** Whenever the lightmap texture is recreated (resize or `?perf` lightmap scale). */
    onLightmapChanged(cb: (change: LightmapChange) => void): Unsubscribe {
        return this.lightmapChanged.on(cb);
    }

    /** `stage` lifecycle step: puts every layer on the stage in render order. */
    attach(): void {
        this.setUpContainersInOrder();
        this.uiContainer.addChild(this.debugText);
        // The lightmap sprite is drawn below everything else in the world
        this.lightsContainer.addChild(this.lightmapSprite);
    }

    /** `stage` lifecycle step: empties every layer and takes it off the stage (nothing is destroyed). */
    detach(): void {
        this.tearDownContainersInOrder();
    }

    /** A `?perf` toggle that concerns the stage. Applied immediately (never waits on the resize debounce). */
    applyPerfToggle(toggle: PerfToggle): void {
        if (!this.perf) return;
        switch (toggle) {
            case 'lights':
                this.syncLightsVisibility();
                break;
            case 'layers':
                this.applyPerfLayers();
                break;
            case 'lightmap':
                this.recreateLightmap(this.viewportSize.width, this.viewportSize.height);
                break;
            case 'filters':
                break; // PostFx
        }
    }

    /**
     * Lights layer visible = debug key 1 on AND the `?perf` Lights toggle on. Both switches go through here:
     * with `?perf` Lights off the lightmap is no longer rendered, so showing it would show a frozen frame.
     */
    syncLightsVisibility(): void {
        this.lightsContainer.visible = Config.Debug.showLights && (this.perf?.lightsOn ?? true);
    }

    /** Number of lights drawn last frame (each adds its sprite and mask to the scratch container). */
    drawnLightCount(): number {
        return Math.floor(this.tempLightmapContainer.children.length / 2);
    }

    /** Display objects across the three entity layers. */
    entityCount(): number {
        return this.preEntitiesContainer.children.length
            + this.entitiesContainer.children.length
            + this.postEntitiesContainer.children.length;
    }

    /**
     * Every resize event: the renderer and viewport follow the window at once (cheap; the canvas never sits
     * off-centre under the pointer) and, if the size changed, the camera re-centres (an unchanged size keeps
     * the dead-zone follow position and any running shake). Only the lightmap texture rebuild is debounced,
     * with a max wait so a long drag still rebuilds every RESIZE_MAX_WAIT_MS: until it lands, the old texture
     * and sprite keep their size at the top-left, so lights stay aligned with the world and only a newly
     * exposed edge is briefly unlit.
     */
    private onWindowResize(): void {
        if (this.syncViewport()) this.resized.emit();

        const now = performance.now();
        this.resizePendingSince ??= now;
        if (now - this.resizePendingSince >= RESIZE_MAX_WAIT_MS) {
            this.rebuildLightmapIfStale();
            this.resizePendingSince = now; // The trailing rebuild below still follows the last event
        }

        if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
        this.resizeTimer = setTimeout(() => {
            this.resizeTimer = null;
            this.resizePendingSince = null;
            // Renderer, viewport, lightmap textures, then the camera. The camera only re-centres if the window
            // changed again since the last event (e.g. iOS's late rotation size): a second snap would throw away
            // the dead-zone follow position and cut off a running shake.
            const changed = this.syncViewport();
            this.rebuildLightmapIfStale();
            if (changed) this.resized.emit();
        }, RESIZE_DEBOUNCE_MS);
    }

    /** Resize path only: recreates the lightmap unless it was already built for the current viewport size. */
    private rebuildLightmapIfStale(): void {
        const { width, height } = this.viewportSize;
        if (this.lightmapBuiltFor.width === width && this.lightmapBuiltFor.height === height) return;
        this.recreateLightmap(width, height);
    }

    /** Resizes the renderer to the window (if it differs) and stores the new viewport size in place. Returns whether the size changed. */
    private syncViewport(): boolean {
        const width = window.innerWidth;
        const height = window.innerHeight;
        const changed = this.app.renderer.width !== width || this.app.renderer.height !== height;
        if (changed) this.app.renderer.resize(width, height);
        this.viewportSize.width = width;
        this.viewportSize.height = height;
        return changed;
    }

    /**
     * Recreates the lightmap texture. Its size is viewport * the `?perf` lightmap scale (1 in normal play);
     * the sprite stays viewport-sized, so a smaller texture is simply upscaled. The pipeline draws the
     * lights at zoom * scale to match (see LightRenderPipeline.setLightmapScale, wired to `lightmapChanged`).
     */
    private recreateLightmap(width: number, height: number): void {
        const scale = this.perf?.lightmapScale ?? 1;
        const texWidth = Math.max(1, Math.round(width * scale));
        const texHeight = Math.max(1, Math.round(height * scale));

        // Recreate the lightmap texture to avoid artifacts
        this._lightmapTexture.destroy(true);
        this._lightmapTexture = PIXI.RenderTexture.create({ width: texWidth, height: texHeight });
        this.lightmapSprite.texture = this._lightmapTexture;
        this.lightmapBuiltFor.width = width;
        this.lightmapBuiltFor.height = height;
        this.lightmapSprite.width = width;
        this.lightmapSprite.height = height;
        this.lightmapSprite.anchor.set(0, 0); // Ensure anchor is top-left

        // Resize backgrounds or overlays used for various post processing effects (and other things)
        this.transparentBgRect.width = texWidth;
        this.transparentBgRect.height = texHeight;

        this.lightmapChanged.emit({ texture: this._lightmapTexture, scale });
    }

    private tearDownContainersInOrder(): void {
        this.tempLightmapContainer.removeChildren();

        this.postEntitiesContainer.removeChildren();
        this.entitiesContainer.removeChildren();
        this.preEntitiesContainer.removeChildren();

        // Clear player view masks before tearing down
        this.entityContainerGroup.mask = null;
        this.entityContainerGroup.removeChildren();
        this.playerViewMask.clear();
        this.playerLightPolygonMask.clear();

        this.lidarContainer.removeChildren();
        this.levelGeometryContainer.removeChildren();
        this.wallsContainer.removeChildren();
        this.lightsContainer.removeChildren();
        this.worldContainer.removeChildren();

        this.uiContainer.removeChildren();
        this.app.stage.removeChildren();
    }

    private setUpContainersInOrder(): void {
        // Add the world container as a big container that will hold the entire world with all its entities and layer
        // that can mimic having a camera, serving as a big carpet that can slide around above the stage.
        this.app.stage.addChild(this.worldContainer); // Added directly to the stage

        // We may want lights off to start with
        this.syncLightsVisibility();
        this.worldContainer.addChild(this.lightsContainer);
        this.worldContainer.addChild(this.wallsContainer); // Opaque rock over the lightmap; under map reveal, LIDAR and entities

        // Debug contour wireframe: must sit above the opaque rock fill or half of it is painted over
        this.levelGeometryContainer.visible = Config.Debug.showContourWireframe;
        this.worldContainer.addChild(this.levelGeometryContainer);
        this.worldContainer.addChild(this.mapRevealContainer); // Under LIDAR so pulses draw on top
        this.worldContainer.addChild(this.lidarContainer);

        // Group the three entity layers so a single mask can be applied to all of them
        this.entityContainerGroup.addChild(this.preEntitiesContainer);
        this.entityContainerGroup.addChild(this.entitiesContainer);
        this.entityContainerGroup.addChild(this.postEntitiesContainer);
        this.playerViewMask.clear();
        this.entityContainerGroup.addChild(this.playerViewMask);
        this.worldContainer.addChild(this.entityContainerGroup);

        this.app.stage.addChild(this.uiContainer); // Added lastly to the stage directly
        this.applyPerfLayers();
    }

    /** `?perf` Layer probe: hide one layer at a time to see where the GPU time goes (no-op without `?perf`). */
    private applyPerfLayers(): void {
        if (!this.perf) return;
        const hidden = this.perf.hiddenLayer;
        this.lightmapSprite.visible = hidden !== 'lightmap';
        this.wallsContainer.visible = hidden !== 'walls';
        this.entityContainerGroup.visible = hidden !== 'entities';
        this.lidarContainer.visible = hidden !== 'lidar';
    }
}
