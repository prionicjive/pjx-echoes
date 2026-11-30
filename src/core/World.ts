import { AdvancedBloomFilter, CRTFilter } from 'pixi-filters';
import { FiltersConfig } from '../config/FiltersConfig';
import type { SkinPreset } from '../config/SkinsConfig';
import * as PIXI from 'pixi.js';
import planck from 'planck';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import { InputManager } from '../input/InputManager.ts';
import { Level } from '../level/Level.ts';
import { LightManager } from '../light/LightManager.ts';
import { ParticleEffectManager } from '../particles/ParticleEffectManager.ts';
import { LevelUtils } from '../utils/LevelUtils.ts';
import { DepthSummary, resolveProcGenForDepth } from '../utils/DepthScaling.ts';
import { PhysicsManager } from '../physics/PhysicsManager';
import { LidarManager } from '../lidar/LidarManager.ts';
import { MapRevealLayer } from '../lidar/MapRevealLayer.ts';
import { DebugOverlay } from './DebugOverlay.ts';
import { MaskingSystem } from './MaskingSystem.ts';
import { CameraManager } from './CameraManager.ts';
import { LightRenderPipeline } from './LightRenderPipeline.ts';
import { CollisionDispatcher } from './CollisionDispatcher.ts';
import { SkinManager } from './SkinManager.ts';
import { AudioManager } from '../audio/AudioManager.ts';
import { TransitionOverlay } from './TransitionOverlay.ts';
import gsap from 'gsap';

export class World {
    private app: PIXI.Application;
    
    // Physics related
    private physicsManager: PhysicsManager | null = null;
    private world: planck.World | null = null;

    // Input related
    private inputManager: InputManager;
    
    // The player
    private player: Player | null = null;

    // The level (with all its entities)
    private level: Level | null = null;

    // PIXI Containers different rendering objects / layers
    private worldContainer!: PIXI.Container; // Added to stage directly
    private bgContainer!: PIXI.Container; // Here and below are added to the world container
    private lightsContainer!: PIXI.Container;
    private levelGeometryContainer!: PIXI.Container; 
    private wallsContainer!: PIXI.Container; // Rounded cave rock fill, above the lightmap so it clips light at the contour
    private preEntitiesContainer!: PIXI.Container;
    private entitiesContainer!: PIXI.Container;
    private postEntitiesContainer!: PIXI.Container;
    private mapRevealContainer!: PIXI.Container; // Glowy cave borders after the Sentry reward
    private lidarContainer!: PIXI.Container;
    private fgContainer!: PIXI.Container; // Final world container / layer
    private uiContainer!: PIXI.Container; // Added lastly to the stage directly

    // Scratch containers never added anywhere, used for temporary rendering
    private tempLightmapContainer!: PIXI.Container; // Not directly added to world

    // Needed for lightmap rendering
    private lightmapTexture!: PIXI.RenderTexture; // Lightmap used for our render-to-texture'ing and post processing of lights
    private lightmapSprite!: PIXI.Sprite;
    private transparentBgRect!: PIXI.Graphics;

    private crtFilter!: CRTFilter;
    private bloomFilter!: AdvancedBloomFilter;
    
    // Player view mode masking containers (owned here; passed to MaskingSystem/LightRenderPipeline)
    private entityContainerGroup!: PIXI.Container;
    private playerViewMask!: PIXI.Graphics;
    private playerLightPolygonMask!: PIXI.Graphics;

    // Subsystems
    private collisionDispatcher!: CollisionDispatcher;
    private cameraManager!: CameraManager;
    private maskingSystem!: MaskingSystem;
    private lightRenderPipeline!: LightRenderPipeline;
    private debugOverlay!: DebugOverlay;

    // LIDAR
    private lidarManager: LidarManager = new LidarManager();

    // Sentry-collection reward (HUD pips + glowy-borders-only map reveal). Per cave, never persisted.
    private mapRevealLayer!: MapRevealLayer;
    private sentriesCollected = 0;
    private sentryTarget = 0;
    private depthSentryTarget = 0; // Depth-scaled target for the current procedural cave
    // Resolved depth-scaling summary of the current procedural cave (null in practice rooms), for the debug overlay
    private caveSummary: DepthSummary | null = null;
    private sentryListener: ((collected: number, target: number) => void) | null = null;

    // Debug text
    private debugText!: PIXI.Text;

    // Need for viewport calculations
    private viewportWidth: number;
    private viewportHeight: number;

    // Deferred reset flag — set inside contact callbacks, acted on after world.step()
    private pendingReset: boolean = false;

    // Level transition state. While true, player input is discarded.
    private overlay: TransitionOverlay;
    private transitioning: boolean = false;
    private coverReady: boolean = false; // Overlay fully opaque: safe to swap the level

    // Practice mode: index (0-based) of the hand-crafted room being played, or null in normal
    // procedural play. Practice rooms never touch saved progress (levelsCompleted / lastSeed).
    private practiceIndex: number | null = null;
    private lidarListener: (() => void) | null = null;

    // True while the intro screen is open: the cave is rendered (lights flicker, preview skins)
    // but physics is not stepped, so sentries can't drift into the idle player behind the menu.
    private physicsHeld: boolean = false;

    // Optional `?seed=` URL override, consumed by the FIRST level only (used for reproducible
    // screenshots such as the OpenGraph image). Later levels are random as usual.
    // Notified whenever `transitioning` changes (HUD visibility)
    private inputLockListener: ((locked: boolean) => void) | null = null;

    private pendingSeedOverride: string | null = new URLSearchParams(window.location.search).get('seed') || null;

    // Stable bound reference for world.on() / world.off() — delegates to collisionDispatcher at call time
    private readonly onBeginContactBound = (contact: planck.Contact) =>
        this.collisionDispatcher.handleContact(contact);

    constructor(app: PIXI.Application, overlay: TransitionOverlay) {
        this.app = app;
        this.overlay = overlay;

        // Initialize input manager
        this.inputManager = new InputManager(app.canvas);

        // Instantiate the various PIXI containers
        this.initializeContainers();

        // Initialize collision dispatcher (depends on preEntitiesContainer from initializeContainers)
        this.collisionDispatcher = new CollisionDispatcher(
            this.preEntitiesContainer,
            () => { if (!this.transitioning) this.pendingReset = true; },
            () => {
                // Ignore repeat exit contacts while a transition is pending/running
                if (!this.transitioning && !this.pendingReset) {
                    if (this.practiceIndex === null) SkinManager.instance.recordLevelCompleted();
                    AudioManager.instance.playSfx('exit');
                }
            },
            this.postEntitiesContainer,
            () => this.onSentryCollected(),
            // Anti sting: a micro-shake, but never while a transition is covering the cave
            () => { if (!this.transitioning && !this.pendingReset) this.cameraManager.shake(); }
        );

        // LIDAR SFX plays only when a pulse actually starts (not on cooldown no-ops)
        this.lidarManager.onFired = () => {
            AudioManager.instance.playSfx('lidar');
            this.lidarListener?.();
        };

        // Initialize masking system (depends on Graphics/Container objects from initializeContainers)
        this.maskingSystem = new MaskingSystem(
            this.playerViewMask,
            this.playerLightPolygonMask,
            this.entityContainerGroup
        );

        // Initialize camera manager (depends on containers from initializeContainers)
        this.cameraManager = new CameraManager(
            this.worldContainer,
            this.lightsContainer,
            () => ({ width: this.viewportWidth, height: this.viewportHeight })
        );

        // Set up viewport dimensions (Will change on resize)
        this.viewportWidth = window.innerWidth;
        this.viewportHeight = window.innerHeight;

        this.initializeTexturesAndGraphicalElements(this.viewportWidth, this.viewportHeight);

        // Initialize light render pipeline (depends on textures from initializeTexturesAndGraphicalElements)
        this.lightRenderPipeline = new LightRenderPipeline(
            this.app.renderer as PIXI.Renderer,
            this.tempLightmapContainer,
            this.lightmapTexture,
            this.transparentBgRect,
            this.playerLightPolygonMask
        );

        // Create post-processing and apply the saved skin's filter look
        this.initializePostProcessingFilters();
        this.applyFilterPreset(SkinManager.instance.getActiveSkin());

        // Live skin changes (preview key, future cosmetics UI) restyle the player and filters in place
        SkinManager.instance.onSkinChanged(skin => this.applySkin(skin));

        // Initialize debug text
        this.initializeDebugText();

        // Initialize debug overlay (depends on debugText, inputManager, lidarManager)
        this.debugOverlay = new DebugOverlay(
            this.debugText,
            this.inputManager,
            this.lightsContainer,
            () => ({ x: this.worldContainer.x, y: this.worldContainer.y }),
            () => {
                const ls = this.lightRenderPipeline.getLightUpdateStats();
                return {
                    caveLine: this.caveDebugLine(),
                    skinName: SkinManager.instance.getActiveSkin().name,
                    audioLine: AudioManager.instance.getDebugLine(),
                    raycastTime: this.lightRenderPipeline.getRaycastTime(),
                    maskUpdateTime: this.maskingSystem.getMaskUpdateTime(),
                    lightRenderTime: this.lightRenderPipeline.getLightRenderTime(),
                    activeLightCount: ls.activeLightCount,
                    culledLightCount: ls.culledLightCount,
                    avgSegmentsPerLight: ls.avgSegmentsPerLight,
                    maxSegmentsPerLight: ls.maxSegmentsPerLight,
                    totalRaySegmentTests: ls.totalRaySegmentTests,
                };
            },
            (enabled: boolean) => { if (!enabled) this.maskingSystem.clearAllMasks(); },
        );

        // TODO Handle additional setup if needed

        // Lastly, initialize the world
        this.init();
    }

    private initializeContainers() {
        this.tempLightmapContainer = new PIXI.Container(); // Not directly added to anything, only used for render to texture / post processing
        
        this.worldContainer = new PIXI.Container(); // Added directly to the stage
        this.bgContainer = new PIXI.Container(); // Here and below are added to the world container
        this.lightsContainer = new PIXI.Container();
        this.levelGeometryContainer = new PIXI.Container();
        this.wallsContainer = new PIXI.Container();
        this.preEntitiesContainer = new PIXI.Container();
        this.entitiesContainer = new PIXI.Container();
        this.postEntitiesContainer = new PIXI.Container();
        this.mapRevealContainer = new PIXI.Container();
        this.lidarContainer = new PIXI.Container();
        this.mapRevealLayer = new MapRevealLayer(this.mapRevealContainer);
        this.fgContainer = new PIXI.Container(); // Final world container / layer
        this.entityContainerGroup = new PIXI.Container(); // Groups pre/main/post entity containers for unified masking
        this.playerViewMask = new PIXI.Graphics();
        this.playerLightPolygonMask = new PIXI.Graphics();
        
        this.uiContainer = new PIXI.Container(); // Added lastly to the stage directly
    }

    private initializeTexturesAndGraphicalElements(width: number, height: number) {
        // Set up basic lightmap-related things
        // This doesn't get added to the world, it is just used for rendering lights to a texture
        this.lightmapTexture = PIXI.RenderTexture.create({ width: width, height: height });
        
        this.lightmapSprite = new PIXI.Sprite(this.lightmapTexture);
        this.lightmapSprite.blendMode = 'add'; // Additive blending for highly saturated lights
        this.lightmapSprite.width = width; // Make sure the lightmap sprite is as big as the screen
        this.lightmapSprite.height = height;
        this.lightmapSprite.alpha = 1;

        // Set up helper background rects
        this.transparentBgRect = new PIXI.Graphics();
        this.transparentBgRect.rect(0, 0, width, height);
        this.transparentBgRect.fill({color: 0x000000, alpha: 0.0});
    }

    private initializePostProcessingFilters() {
        if(!this.app) {
            return;
        }

        this.crtFilter = new CRTFilter({ ...FiltersConfig.crt });
        const { kernels, ...bloomOptions } = FiltersConfig.bloom;
        this.bloomFilter = new AdvancedBloomFilter(bloomOptions);
        // Set after construction: the constructor path for custom kernels is overridden by the
        // default blur/quality options (see FiltersConfig.bloom for why kernels must be contiguous)
        this.bloomFilter.kernels = [...kernels];

        // Apply bloom and CRT to the world (We might not want any of this on UI layer)
        this.worldContainer.filters = [this.bloomFilter, this.crtFilter];
    }

    /**
     * Applies a skin's post-processing look. Only live-mutable properties are touched:
     * bloom kernels are fixed at construction (see FiltersConfig).
     * Disabled filters are skipped by PIXI, and if both are disabled the whole filter pass is skipped.
     */
    private applyFilterPreset(skin: SkinPreset) {
        const { bloom, crt } = skin;
        this.bloomFilter.enabled = bloom.enabled;
        this.bloomFilter.threshold = bloom.threshold;
        this.bloomFilter.bloomScale = bloom.bloomScale;

        const { enabled, ...crtParams } = crt;
        this.crtFilter.enabled = enabled;
        Object.assign(this.crtFilter, crtParams);
    }

    private applySkin(skin: SkinPreset) {
        this.player?.applySkin(skin);
        this.applyFilterPreset(skin);
    }

    private initializeDebugText() {
        if(!this.app) {
            return;
        }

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
    }   

    private init() {
        // Basically, set up a new world!
        this.setUpWorld();

        // Input stays locked (and physics held) behind the intro screen until startPlay()
        this.transitioning = true;
        this.physicsHeld = true;
    }

    /**
     * Called once the intro screen has fully faded out: releases the physics hold and unlocks
     * input. clearState() drops any buffered pointer/tap state and edge flags (e.g. the Space
     * keydown that pressed Play), so nothing leaks into a LIDAR fire or a movement impulse.
     */
    startPlay() {
        this.physicsHeld = false;
        this.endTransition();
    }

    /**
     * Intro re-opened mid-cave (HUD Title button): locks input, holds physics and drops buffered
     * input state. The cave is left intact; startPlay() resumes it. Refused (returns false) while
     * a transition or exit is already in progress.
     */
    pauseForMenu(): boolean {
        if (this.transitioning || this.pendingReset || this.coverReady) return false;
        this.transitioning = true;
        this.physicsHeld = true;
        this.inputManager.clearState();
        this.notifyInputLock();
        return true;
    }

    /** Subscribe to LIDAR pulses actually starting (used to retire the Room 1 hint). */
    onLidarFired(cb: () => void) {
        this.lidarListener = cb;
    }

    /** Current practice room as { index (0-based), total }, or null in normal play. */
    getPracticeProgress(): { index: number; total: number } | null {
        return this.practiceIndex === null
            ? null
            : { index: this.practiceIndex, total: Config.Practice.rooms.length };
    }

    /** Swaps the (frozen, behind-the-intro) cave for practice Room 1. Saved progress is untouched. */
    startPractice() {
        this.practiceIndex = 0;
        this.reset();
    }

    /** Leaves practice for a fresh procedural cave at the current depth. Saved progress is untouched. */
    leavePractice() {
        if (this.practiceIndex === null) return;
        this.practiceIndex = null;
        this.reset();
    }

    /** True while input is discarded (intro, level transition, or menu). */
    isInputLocked(): boolean {
        return this.transitioning || this.pendingReset;
    }

    /** Subscribe to input lock/unlock (drives HUD visibility). Fires on every change. */
    onInputLockChanged(cb: (locked: boolean) => void) {
        this.inputLockListener = cb;
    }

    private notifyInputLock() {
        this.inputLockListener?.(this.transitioning);
    }

    /** Subscribe to Sentry progress (HUD pips). Fires on every pickup and on every new cave. */
    onSentryProgress(cb: (collected: number, target: number) => void) {
        this.sentryListener = cb;
    }

    getSentryProgress(): { collected: number; target: number } {
        return { collected: this.sentriesCollected, target: this.sentryTarget };
    }

    private onSentryCollected() {
        // Same guards as exit contacts: nothing counts while a transition is pending/running
        if (this.transitioning || this.pendingReset) return;
        if (this.sentryTarget <= 0 || this.sentriesCollected >= this.sentryTarget) return;

        this.sentriesCollected++;
        this.sentryListener?.(this.sentriesCollected, this.sentryTarget);

        if (this.sentriesCollected >= this.sentryTarget) this.triggerMapReveal();
    }

    private triggerMapReveal() {
        if (!this.level || !this.player?.body) return;
        const pos = this.player.body.getPosition();
        const ppm = Config.PixelsPerMeter;
        this.mapRevealLayer.reveal(this.level.getContourLoops(), { x: pos.x * ppm, y: pos.y * ppm });
        AudioManager.instance.playSfx('mapReveal');
    }

    /** Depth of the cave being entered (levels completed so far + 1). */
    private currentDepth(): number {
        return SkinManager.instance.getLevelsCompleted() + 1;
    }

    /** Debug overlay line: the active cave's depth, resolved size and entity counts. */
    private caveDebugLine(): string {
        const c = this.caveSummary;
        if (!c) {
            const p = this.getPracticeProgress();
            return p ? `Practice ${p.index + 1}/${p.total} (next depth ${this.currentDepth()})` : 'Cave: n/a';
        }
        return `Depth ${c.depth} | Cave ${c.width}x${c.height} | open ${c.percentOpen} | exits ${c.numExits} | ` +
            `T${c.torches} A${c.antis} S${c.sentries} | reveal ${c.sentryTarget} | lights ${c.totalLights}`;
    }

    /** Transition card for the level about to be entered (practice room, hand-off, or next depth). */
    private nextCard(): { title: string; subtitle?: string } {
        const depthCard = { title: `${Config.Transition.depthLabel} ${this.currentDepth()}` };
        if (this.practiceIndex === null) return depthCard;

        const rooms = Config.Practice.rooms;
        const next = this.practiceIndex + 1;
        if (next >= rooms.length) return { ...depthCard, subtitle: Config.Practice.handoffSubtitle };
        return { title: `${Config.Practice.label} ${next + 1} / ${rooms.length}`, subtitle: rooms[next].subtitle };
    }

    /** Level exit: lock input, fade in; the swap itself happens in update() once covered. */
    private async beginTransition() {
        this.transitioning = true;
        this.notifyInputLock();
        AudioManager.instance.duckMusic();
        await this.overlay.show(this.nextCard());
        this.coverReady = true;
    }

    /** Called after the level swap, while still covered: hold, fade out, unlock. */
    private async finishTransition() {
        const T = Config.Transition;
        await this.wait(T.holdDuration);
        AudioManager.instance.restoreMusic(); // Music swells back as the next cave fades in
        await this.overlay.hide(T.fadeOutDuration);
        this.endTransition();
    }

    private endTransition() {
        this.inputManager.clearState();
        this.transitioning = false;
        this.notifyInputLock();
    }

    private wait(seconds: number): Promise<void> {
        return new Promise(resolve => { gsap.delayedCall(seconds, resolve); });
    }

    /**
     * Resets the game state: clears containers, destroys physics bodies,
     * and generates a fresh level and player.
     */
    private reset() {
        // TODO Consider how / what to reset or destroy and rebuild
        if (!this.app) return;

        // Tear down the old world
        this.tearDownWorld();

        // ------------------------
        // NOW, it's time to add things and set up a new world
        // ------------------------
        this.setUpWorld();
    }

    private tearDownWorld() {
        // Drop any in-flight camera shake so no offset carries into the next cave
        this.cameraManager.clearShake();

        // Null out mutable references in subsystems before any destruction
        this.collisionDispatcher.setPlayer(null);
        this.collisionDispatcher.setLevel(null);
        this.cameraManager.setPlayer(null);
        this.cameraManager.setLevel(null);
        this.maskingSystem.setPlayer(null);
        this.lightRenderPipeline.setPlayer(null);
        this.debugOverlay.setPlayer(null);
        this.debugOverlay.setLevel(null);

        // Tear down dynamic entities
        this.tearDownEntities();
        
        // Empty the various PIXI containers in order
        this.tearDownContainersInOrder();

        // Remove all lights
        LightManager.instance.removeAllLights();

        // Drop the map reveal (kills its tweens) and the Sentry progress for the next cave
        this.mapRevealLayer.clear();
        this.sentriesCollected = 0;
        this.sentryTarget = 0;

        // Reset LIDAR state (clears active pulses/glows without destroying the Graphics object)
        this.lidarManager.reset();

        // Remove all effects
        ParticleEffectManager.instance.removeAllEffects();
        
        // Remove all bodies / fixtures from Planck world
        this.physicsManager?.destroy();

        // Remove any listeners
        this.world!.off('begin-contact', this.onBeginContactBound);
        this.world = null;
    
        // Remove the physics manager
        this.physicsManager = null;
    }

    private setUpWorld() {
        // Add empty containers in the proper order / heiarchy, then we can add directly to the containers as needed
        this.setUpContainersInOrder();

        // Add the debug text to the UI container
        this.uiContainer.addChild(this.debugText);

        // Add the sprite that contains the render texture of the light map, to be draw sort of below everything else
        this.lightsContainer.addChild(this.lightmapSprite); // Do the lightmap before any of the other world entities are processed / rendered
        // TODO Any other render-to-textures that need to be at the screen level and NOT on the world (As the camera there moves)?

        // TODO This may be too drastic, but regenerate entire Planck world and the physics manager
        this.world = new planck.World(new planck.Vec2(0, 0)); // No gravity
        this.world.on('begin-contact', this.onBeginContactBound);
        this.physicsManager = new PhysicsManager(this.world);

        const containers = {
            bgContainer: this.bgContainer,
            levelGeometryContainer: this.levelGeometryContainer,
            wallsContainer: this.wallsContainer,
            preEntitiesContainer: this.preEntitiesContainer,
            entitiesContainer: this.entitiesContainer,
            postEntitiesContainer: this.postEntitiesContainer
        };
        const practiceRoom = this.practiceIndex === null ? null : Config.Practice.rooms[this.practiceIndex];
        this.caveSummary = null;
        if (practiceRoom) {
            // Hand-crafted room: same Level pipeline, but never recorded as the last seed
            this.level = LevelUtils.createLevelFromAscii(
                this.app.renderer,
                this.world,
                this.physicsManager,
                containers,
                practiceRoom.rows,
                this.lidarManager,
                `practice-${this.practiceIndex! + 1}`
            );
        } else {
            // Create a procedurally generated level, scaled to the current depth
            const resolved = resolveProcGenForDepth(this.currentDepth());
            this.caveSummary = resolved.summary;
            this.depthSentryTarget = resolved.sentryTarget;
            const seedOverride = this.pendingSeedOverride ?? undefined;
            this.pendingSeedOverride = null;
            this.level = LevelUtils.createProcGenLevel(
                this.app.renderer,
                this.world,
                this.physicsManager,
                containers,
                resolved.options,
                this.lidarManager,
                seedOverride
            );

            // Remember the seed of the level being played
            SkinManager.instance.setLastSeed(this.level.getSeed());
        }

        // Get the player - our "first class" entity (built with the active skin)
        this.player = this.level.getPlayer();

        // Propagate mutable references to subsystems
        this.collisionDispatcher.setPlayer(this.player);
        this.collisionDispatcher.setLevel(this.level);
        this.cameraManager.setPlayer(this.player);
        this.cameraManager.setLevel(this.level);
        this.maskingSystem.setPlayer(this.player);
        this.lightRenderPipeline.setPlayer(this.player);
        this.debugOverlay.setPlayer(this.player);
        this.debugOverlay.setLevel(this.level);

        // Instantly center camera on player to avoid an initial soft follow
        this.cameraManager.instantlyCenterCamera();

        // Sentry target for this cave: configured value, clamped to the Sentries that spawned
        this.sentriesCollected = 0;
        this.sentryTarget = Math.min(
            practiceRoom ? practiceRoom.sentryTarget : this.depthSentryTarget,
            this.level.getInitialSentryCount()
        );
        this.sentryListener?.(0, this.sentryTarget);
    }

    private tearDownEntities() {
         // Destroy the level (and all entities within, including the player)
        this.level!.destroy();
    }

    private tearDownContainersInOrder() {
        this.tempLightmapContainer.removeChildren();
        
        this.fgContainer.removeChildren();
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
        this.bgContainer.removeChildren();
        this.worldContainer.removeChildren();
        
        this.uiContainer.removeChildren();
        this.app.stage.removeChildren();
    }

    private setUpContainersInOrder() {
        // Add the world container as a big container that will hold the entire world with all its entities and layer
        // that can mimic having a camera, serving as a big carpet that can slide around above the stage.
        this.app.stage.addChild(this.worldContainer); // Added directly to the stage

        this.worldContainer.addChild(this.bgContainer); // Here and below are added to the world container

        // We may want lights off to start with
        this.lightsContainer.visible = Config.Debug.showLights;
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

        this.worldContainer.addChild(this.fgContainer); // End of world containers / layers
        
        this.app.stage.addChild(this.uiContainer); // Added lastly to the stage directly
    }
    
    /**
     * Called every frame. Steps physics, updates entities, and handles camera movement.
     * @param {number} deltaTime - Time since the last frame, in seconds.
     */
    update(deltaTime: number) { 
        // Poll gamepad first so edge-triggered button state is fresh for this frame
        this.inputManager.pollGamepad();
        if (this.inputManager.anyGamepadButtonJustPressed()) AudioManager.instance.nudge();

        // Handle debugging input
        this.debugOverlay.handleDebugInput();

        // Handle input, as this might affect the physics
        this.updateFromInput(deltaTime);

        // Update and step the physics
        this.physicsManager?.update();
        if (!this.physicsHeld) this.world!.step(deltaTime);

        // Check for a reset requested from inside a contact callback (must happen after world.step)
        if (this.pendingReset) {
            this.pendingReset = false;
            void this.beginTransition();
        }

        // Overlay is fully opaque: swap the level out of sight
        if (this.coverReady) {
            this.coverReady = false;
            if (this.practiceIndex !== null) {
                // Next practice room, or hand off to normal procedural play after the last one
                this.practiceIndex = this.practiceIndex + 1 < Config.Practice.rooms.length ? this.practiceIndex + 1 : null;
            }
            this.reset();
            void this.finishTransition();
            return;
        }
    
        // Update level 
        // (For player, dynamic entities, static entities with effect, dynamic geometry, etc)
        this.level!.update(deltaTime);

        // Update particle effects
        ParticleEffectManager.instance.update(deltaTime);

        // Update LIDAR
        this.lidarManager.update(deltaTime);

        // Update camera
        this.cameraManager.updateCamera(deltaTime);

        // Update and render the lights
        this.lightRenderPipeline.updateAndRenderLights(
            this.cameraManager.getCameraOffset(),
            this.viewportWidth,
            this.viewportHeight,
            this.cameraManager.getScale()
        );

        // Apply/clear the player-view mask on entity containers (must run after lights update the polygon)
        this.maskingSystem.updatePlayerViewMask();

        // Render LIDAR (uses camera offset, same as lights)
        this.renderLidar();

        // Update anything needed for post processing
        this.updatePostProcessing(deltaTime);

        // Update debug text
        if (Config.Debug.showDebugText) {
            this.debugOverlay.updateDebugText();
        }
    }

    private updateFromInput(deltaTime: number) {
        if (!this.player || !this.player.sprite) return;

        const levelPosition = { x: this.worldContainer.x, y: this.worldContainer.y };
        const scale = this.cameraManager.getScale();
        const playerWorldPos = { x: this.player.sprite.x, y: this.player.sprite.y };
        const playerScreenPos = {
            x: playerWorldPos.x * scale + levelPosition.x,
            y: playerWorldPos.y * scale + levelPosition.y
        };
    
        const actions = this.inputManager.getActions();

        // Global controls work even while a transition is running
        if (actions.toggleMute) {
            AudioManager.instance.toggleMute();
        }

        // Discard all other input during transitions (and drain edge flags so nothing buffers)
        if (this.transitioning) {
            this.inputManager.update();
            return;
        }

        if (actions.cycleSkin) {
            SkinManager.instance.cycleNext();
        }

        // Zoom (ignored during the intro and transitions by the guard above)
        if (actions.zoomReset) this.cameraManager.resetZoom();
        this.cameraManager.applyZoomInput(actions.zoomImpulse + actions.zoomRate * Config.Camera.Zoom.keyRatePerSecond * deltaTime);

        this.player.handleInput(
            actions,
            { levelPosition, playerScreenPos, scale },
            deltaTime
        );

        // Reset flags
        this.inputManager.update();
    }

    private renderLidar() {
        this.lidarManager.render(this.lidarContainer);
    }

    // @ts-ignore
    private updatePostProcessing(deltaTime: number) 
    {
        if (this.crtFilter.enabled) {
            this.crtFilter.seed = Math.random();
        }
    }

    /**
     * Handles window resize events.
     * 
     * Updates the viewport dimensions, recalculates the visible world area, optionally updates the camera position, resizes backgrounds and overlays, updates lightmaps and render textures, and triggers any UI manager resize events.
     * @param {number} width - New width of the window in pixels.
     * @param {number} height - New height of the window in pixels.
     */
    onResize(width: number, height: number) {
        // Update viewport dimensions
        this.viewportWidth = width;
        this.viewportHeight = height;

        // Resize textures, render textures and graphical helper elements
        this.resizeTexturesAndGraphicalElements(width, height);
    
        // Optionally, recenter camera or update camera logic
        this.cameraManager.instantlyCenterCamera();
    }

    private resizeTexturesAndGraphicalElements(width: number, height: number) {
        // Recreate the lightmap texture to avoid artifacts
        if (this.lightmapTexture) {
            this.lightmapTexture.destroy(true);
        }
        this.lightmapTexture = PIXI.RenderTexture.create({ width, height });
        this.lightRenderPipeline.setLightmapTexture(this.lightmapTexture);
        this.lightmapSprite.texture = this.lightmapTexture;
        this.lightmapSprite.width = width;
        this.lightmapSprite.height = height;
        this.lightmapSprite.anchor.set(0, 0); // Ensure anchor is top-left

        // Resize backgrounds or overlays used for various post processing effects (and other things)
        if (this.transparentBgRect) {
            this.transparentBgRect.width = width;
            this.transparentBgRect.height = height;
        }  
    }
}
