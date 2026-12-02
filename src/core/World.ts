import { BloomCrtFilter } from './BloomCrtFilter.ts';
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
import { LevelFactory } from '../level/LevelFactory.ts';
import type { LevelServices } from '../level/LevelContext.ts';
import { buildPracticeBlueprint, buildProcGenBlueprint } from '../level/LevelBlueprint.ts';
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
import { GameFlow, type SentryProgress } from './GameFlow.ts';
import { transitionCard, caveDebugLine } from './FlowLabels.ts';
import { LevelLifecycle, LEVEL_STEP_ORDER, type LevelStepName, type LifecycleStep, type LevelBound, type LevelSession } from './LevelLifecycle.ts';
import { Emitter, type Unsubscribe } from './Emitter.ts';
import { LeakCheck } from '../dev/LeakCheck.ts';
import { PerfOverlay, PerfStage, PerfSample, PerfToggle } from '../dev/PerfOverlay.ts';

/** One level step's hooks; the step's name and position come from LEVEL_STEP_ORDER. */
type StepHooks = Omit<LifecycleStep, 'name'>;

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
    private lightsContainer!: PIXI.Container; // Here and below are added to the world container
    private levelGeometryContainer!: PIXI.Container; 
    private wallsContainer!: PIXI.Container; // Rounded cave rock fill, above the lightmap so it clips light at the contour
    private preEntitiesContainer!: PIXI.Container;
    private entitiesContainer!: PIXI.Container;
    private postEntitiesContainer!: PIXI.Container;
    private mapRevealContainer!: PIXI.Container; // Glowy cave borders after the Sentry reward
    private lidarContainer!: PIXI.Container;
    private uiContainer!: PIXI.Container; // Added lastly to the stage directly

    // Scratch containers never added anywhere, used for temporary rendering
    private tempLightmapContainer!: PIXI.Container; // Not directly added to world

    // Needed for lightmap rendering
    private lightmapTexture!: PIXI.RenderTexture; // Lightmap used for our render-to-texture'ing and post processing of lights
    private lightmapSprite!: PIXI.Sprite;
    private transparentBgRect!: PIXI.Graphics;

    private postFx!: BloomCrtFilter;
    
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

    // Sentry-collection reward (HUD pips + glowy-borders-only map reveal). Per cave, never persisted;
    // the count itself lives in GameFlow.
    private mapRevealLayer!: MapRevealLayer;
    private depthSentryTarget = 0; // Depth-scaled target for the current procedural cave
    // Resolved depth-scaling summary of the current procedural cave (null in practice rooms), for the debug overlay
    private caveSummary: DepthSummary | null = null;
    private readonly sentryProgress = new Emitter<SentryProgress>();

    // Debug text
    private debugText!: PIXI.Text;

    // Need for viewport calculations
    private viewportWidth: number;
    private viewportHeight: number;

    // Session / flow state (intro hold, play, exit transitions, menu, practice progression, Sentry count,
    // one-shot `?seed=` override): pure and unit-tested. The physics step only runs while the intro is
    // closed, so sentries can't drift into the idle player behind the menu. Practice rooms never touch
    // saved progress (levelsCompleted / lastSeed).
    private readonly flow = new GameFlow({
        practiceRoomCount: Config.Practice.rooms.length,
        seedOverride: new URLSearchParams(window.location.search).get('seed'),
    });
    private overlay: TransitionOverlay;
    private readonly lidarFired = new Emitter();
    private readonly inputLockChanged = new Emitter<boolean>(); // HUD visibility

    // Ordered attach/detach of everything bound to one level (see buildLevelLifecycle)
    private lifecycle!: LevelLifecycle;

    // Dev-only (`?leakcheck`): GSAP / PIXI counts sampled between level detach and attach
    private readonly leakCheck: LeakCheck | null;

    // Global managers exposed to level code through LevelContext.services
    private readonly levelServices: LevelServices = {
        lights: LightManager.instance,
        particles: ParticleEffectManager.instance,
        audio: AudioManager.instance,
    };

    // `?perf` profiling overlay (docs/performance.md): null in normal play, where it costs one null check per stage
    private readonly perf: PerfOverlay | null;

    // Stable bound reference for world.on() / world.off() — delegates to collisionDispatcher at call time
    private readonly onBeginContactBound = (contact: planck.Contact) =>
        this.collisionDispatcher.handleContact(contact);

    constructor(app: PIXI.Application, overlay: TransitionOverlay) {
        this.app = app;
        this.overlay = overlay;

        // import.meta.env.DEV is false in production builds, so the leak check is compiled out there
        this.leakCheck = import.meta.env.DEV && LeakCheck.isRequested()
            ? new LeakCheck(app.renderer as PIXI.Renderer, () => {
                const fx = ParticleEffectManager.instance.getDebugCounts();
                return { lights: LightManager.instance.getLightCount(), effects: fx.active, pooled: fx.pooled };
            })
            : null;

        // Created before the filters and the first level so their toggles and build marks are seen
        this.perf = PerfOverlay.create(app, () => this.perfSample(), toggle => this.onPerfToggle(toggle));
        if (this.perf) this.perf.bloomHalf = FiltersConfig.bloom.halfRes;

        // Input lock flips (intro, exits, menu) drive the HUD
        this.flow.onInputLockChanged(locked => this.inputLockChanged.emit(locked));

        // Initialize input manager
        this.inputManager = new InputManager(app.canvas);

        // Instantiate the various PIXI containers
        this.initializeContainers();

        // Initialize collision dispatcher (depends on preEntitiesContainer from initializeContainers)
        this.collisionDispatcher = new CollisionDispatcher({
            preEntitiesContainer: this.preEntitiesContainer,
            postEntitiesContainer: this.postEntitiesContainer,
            // Exit contact: counted once (repeat contacts and contacts mid-transition are refused by the flow);
            // the transition itself starts after world.step()
            onExitReached: () => {
                if (!this.flow.requestExit()) return;
                if (this.flow.practiceIndex === null) SkinManager.instance.recordLevelCompleted();
                AudioManager.instance.playSfx('exit');
            },
            onSentryCollected: () => this.onSentryCollected(),
            // Anti sting: a micro-shake, but never while a transition is covering the cave
            onAntiCollected: () => { if (this.flow.acceptsGameplayEvents()) this.cameraManager.shake(); },
        });

        // LIDAR SFX plays only when a pulse actually starts (not on cooldown no-ops)
        this.lidarManager.onFired = () => {
            AudioManager.instance.playSfx('lidar');
            this.lidarFired.emit();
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
                    caveLine: caveDebugLine(this.caveSummary, this.flow.practiceProgress(), this.currentDepth()),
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

        // Lastly, build the opening cave. Input stays locked (and physics held) behind the intro until startPlay()
        this.lifecycle = this.buildLevelLifecycle();
        this.lifecycle.attach();
    }

    /**
     * One attach/detach pair per `LEVEL_STEP_ORDER` name; the order comes from that constant alone (the
     * Record type rejects a missing or extra step). Ordering constraints it encodes:
     * - physics before the level (bodies) and stage before the level (containers it builds into);
     * - the level before every level-bound subsystem (they receive its player);
     * - on detach, every subsystem drops its refs (camera also clears its shake) before level.destroy();
     *   level.destroy() runs before the lights/particles sweep (entity effects destroyed, pooled bursts
     *   recycled, mid-fade lights destroyed with their fade tweens) and before physics.destroy() flushes
     *   the bodies it queued.
     * Resulting teardown: session, debug overlay, light pipeline, masking, camera, collisions, level,
     * stage containers, lights / map reveal / LIDAR / particles, physics.
     */
    private buildLevelLifecycle(): LevelLifecycle {
        const bind = (system: LevelBound<Level, Player>): StepHooks => ({
            attach: () => system.attach(this.session()),
            detach: () => system.detach(),
        });
        const hooks: Record<LevelStepName, StepHooks> = {
            physics: {
                attach: () => {
                    this.world = new planck.World(new planck.Vec2(0, 0)); // No gravity
                    this.world.on('begin-contact', this.onBeginContactBound);
                    this.physicsManager = new PhysicsManager(this.world);
                },
                detach: () => {
                    // Remove all bodies / fixtures (including those queued by level.destroy), then the listener
                    this.physicsManager?.destroy();
                    this.world?.off('begin-contact', this.onBeginContactBound);
                    this.world = null;
                    this.physicsManager = null;
                },
            },
            // Global managers with per-level state: nothing to set up, swept after the level is destroyed
            levelEffects: {
                attach: () => {},
                detach: () => {
                    LightManager.instance.removeAllLights(); // also kills mid-fade tweens
                    this.mapRevealLayer.clear(); // kills its timeline
                    this.lidarManager.reset(); // keeps the shared glow Graphics
                    ParticleEffectManager.instance.removeAllEffects(); // recycles pooled bursts
                },
            },
            stage: {
                attach: () => {
                    this.setUpContainersInOrder();
                    this.uiContainer.addChild(this.debugText);
                    // The lightmap sprite is drawn below everything else in the world
                    this.lightsContainer.addChild(this.lightmapSprite);
                },
                detach: () => this.tearDownContainersInOrder(),
            },
            level: {
                attach: () => this.buildLevel(),
                detach: () => {
                    // Destroys every entity (player included): sprites, lights, effects; bodies are queued
                    this.level?.destroy();
                    this.level = null;
                    this.player = null;
                },
            },
            collisions: bind(this.collisionDispatcher),
            camera: bind(this.cameraManager), // attach snaps the camera onto the new player
            masking: bind(this.maskingSystem),
            lightPipeline: bind(this.lightRenderPipeline),
            debugOverlay: bind(this.debugOverlay),
            session: {
                attach: () => {
                    // Sentry target for this cave: configured value, clamped to the Sentries that spawned
                    const room = this.currentPracticeRoom();
                    this.flow.beginCave(Math.min(
                        room ? room.sentryTarget : this.depthSentryTarget,
                        this.level!.getInitialSentryCount()
                    ));
                    this.sentryProgress.emit(this.flow.sentryProgress());
                },
                detach: () => this.flow.endCave(),
            },
        };
        return new LevelLifecycle(LEVEL_STEP_ORDER.map(name => ({ name, ...hooks[name] })));
    }

    private session(): LevelSession<Level, Player> {
        return { level: this.level!, player: this.player! };
    }

    private currentPracticeRoom() {
        const index = this.flow.practiceIndex;
        return index === null ? null : Config.Practice.rooms[index];
    }

    /** Builds the practice room or the depth-scaled procedural cave the flow points at. */
    private buildLevel() {
        this.perf?.beginBuild(); // the blueprint builders (via LevelFactory.markPhase) and Level add phase marks; endBuild closes it below
        const deps = {
            physicsWorld: this.world!,
            physicsManager: this.physicsManager!,
            containers: {
                levelGeometryContainer: this.levelGeometryContainer,
                wallsContainer: this.wallsContainer,
                preEntitiesContainer: this.preEntitiesContainer,
                entitiesContainer: this.entitiesContainer,
                postEntitiesContainer: this.postEntitiesContainer
            },
            lidarManager: this.lidarManager,
            services: this.levelServices,
        };
        const practiceRoom = this.currentPracticeRoom();
        this.caveSummary = null;
        if (practiceRoom) {
            // Hand-crafted room: same Level pipeline, but never recorded as the last seed
            const blueprint = buildPracticeBlueprint(this.flow.practiceIndex!, LevelFactory.markPhase);
            this.level = LevelFactory.create(blueprint, deps);
        } else {
            // Create a procedurally generated level, scaled to the current depth
            const resolved = resolveProcGenForDepth(this.currentDepth());
            this.caveSummary = resolved.summary;
            this.depthSentryTarget = resolved.sentryTarget;
            const blueprint = buildProcGenBlueprint(resolved.options, this.flow.takeSeedOverride() ?? undefined, LevelFactory.markPhase);
            this.level = LevelFactory.create(blueprint, deps);

            // Remember the seed of the level being played
            SkinManager.instance.setLastSeed(this.level.getSeed());
        }

        // Get the player - our "first class" entity (built with the active skin)
        this.player = this.level.getPlayer();
        this.perf?.endBuild();
    }

    private initializeContainers() {
        this.tempLightmapContainer = new PIXI.Container(); // Not directly added to anything, only used for render to texture / post processing
        
        this.worldContainer = new PIXI.Container(); // Added directly to the stage
        this.lightsContainer = new PIXI.Container(); // Here and below are added to the world container
        this.levelGeometryContainer = new PIXI.Container();
        this.wallsContainer = new PIXI.Container();
        this.preEntitiesContainer = new PIXI.Container();
        this.entitiesContainer = new PIXI.Container();
        this.postEntitiesContainer = new PIXI.Container();
        this.mapRevealContainer = new PIXI.Container();
        this.lidarContainer = new PIXI.Container();
        this.mapRevealLayer = new MapRevealLayer(this.mapRevealContainer);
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
        // Bloom + CRT as ONE filter (see BloomCrtFilter): two chained filters cost an extra full-resolution pass
        const { kernels, halfRes, halfKernels, halfPixelSize, ...bloomOptions } = FiltersConfig.bloom;
        this.postFx = new BloomCrtFilter({ ...bloomOptions, ...FiltersConfig.crt, kernels });
        if (halfRes) this.postFx.setBlurResolution(2, halfKernels, halfPixelSize);

        // Apply bloom and CRT to the world (We might not want any of this on UI layer)
        this.worldContainer.filters = [this.postFx];
    }

    /**
     * Applies a skin's post-processing look. Only live-mutable properties are touched:
     * bloom kernels are fixed at construction (see FiltersConfig).
     * PIXI ignores a filter's `enabled` flag inside a chain (it only skips the pass when every filter is
     * off), so the chain itself holds only enabled filters. No enabled filter = no filter pass.
     */
    private applyFilterPreset(skin: SkinPreset) {
        const { bloom, crt } = skin;
        const { enabled, ...crtParams } = crt;
        // `?perf` A/B toggles override the skin, so cycling skins can't silently undo them
        const bloomOn = bloom.enabled && (this.perf?.bloomOn ?? true);
        const crtOn = enabled && (this.perf?.crtOn ?? true);

        const fx = this.postFx;
        fx.bloomEnabled = bloomOn;
        fx.crtEnabled = crtOn;
        fx.enabled = bloomOn || crtOn;
        fx.threshold = bloom.threshold;
        fx.bloomScale = bloom.bloomScale;
        // `?perf` Bloom full/half A/B; without `?perf` the config decides (set once at construction)
        if (this.perf) {
            const half = this.perf.bloomHalf;
            const { halfKernels, halfPixelSize, kernels } = FiltersConfig.bloom;
            if (half) fx.setBlurResolution(2, halfKernels, halfPixelSize);
            else fx.setBlurResolution(1, kernels);
        }
        Object.assign(fx, crtParams);
        this.worldContainer.filters = fx.enabled ? [fx] : [];
    }

    private applySkin(skin: SkinPreset) {
        this.player?.applySkin(skin);
        this.applyFilterPreset(skin);
    }

    private initializeDebugText() {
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

    /**
     * Called once the intro screen has fully faded out: releases the physics hold and unlocks
     * input. clearState() drops any buffered pointer/tap state and edge flags (e.g. the Space
     * keydown that pressed Play), so nothing leaks into a LIDAR fire or a movement impulse.
     */
    startPlay() {
        this.inputManager.clearState();
        this.flow.startPlay();
    }

    /**
     * Intro re-opened mid-cave (HUD Title button): locks input, holds physics and drops buffered
     * input state. The cave is left intact; startPlay() resumes it. Refused (returns false) while
     * a transition or exit is already in progress.
     */
    pauseForMenu(): boolean {
        if (!this.flow.pauseForMenu()) return false;
        this.inputManager.clearState();
        return true;
    }

    /** Subscribe to LIDAR pulses actually starting (used to retire the Room 1 hint). */
    onLidarFired(cb: () => void): Unsubscribe {
        return this.lidarFired.on(cb);
    }

    /** Current practice room as { index (0-based), total }, or null in normal play. */
    getPracticeProgress(): { index: number; total: number } | null {
        return this.flow.practiceProgress();
    }

    /** Swaps the (frozen, behind-the-intro) cave for practice Room 1. Saved progress is untouched. */
    startPractice() {
        if (this.flow.startPractice()) this.reset();
    }

    /** Leaves practice for a fresh procedural cave at the current depth. Saved progress is untouched. */
    leavePractice() {
        if (this.flow.leavePractice()) this.reset();
    }

    /** True while input is discarded (intro, level transition, or menu). */
    isInputLocked(): boolean {
        return this.flow.isInputLocked();
    }

    /** Subscribe to input lock/unlock (drives HUD visibility). Fires on every change. */
    onInputLockChanged(cb: (locked: boolean) => void): Unsubscribe {
        return this.inputLockChanged.on(cb);
    }

    /** Subscribe to Sentry progress (HUD pips). Fires on every pickup and on every new cave. */
    onSentryProgress(cb: (progress: SentryProgress) => void): Unsubscribe {
        return this.sentryProgress.on(cb);
    }

    getSentryProgress(): SentryProgress {
        return this.flow.sentryProgress();
    }

    private onSentryCollected() {
        // Same guards as exit contacts: nothing counts while a transition is pending/running
        const result = this.flow.recordSentryPickup();
        if (result === 'ignored') return;

        this.sentryProgress.emit(this.flow.sentryProgress());

        if (result === 'completed') this.triggerMapReveal();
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

    /** Level exit (input already locked by the flow): fade in; the swap happens in update() once covered. */
    private async beginTransition() {
        AudioManager.instance.duckMusic();
        await this.overlay.show(transitionCard(this.flow.nextLevel(), this.currentDepth()));
        this.flow.coverComplete();
    }

    /** Called after the level swap, while still covered: hold, fade out, unlock. */
    private async finishTransition() {
        const T = Config.Transition;
        await this.wait(T.holdDuration);
        AudioManager.instance.restoreMusic(); // Music swells back as the next cave fades in
        await this.overlay.hide(T.fadeOutDuration);
        this.inputManager.clearState();
        this.flow.revealComplete();
    }

    private wait(seconds: number): Promise<void> {
        return new Promise(resolve => { gsap.delayedCall(seconds, resolve); });
    }

    /**
     * Level reset: detaches everything bound to the current level (reverse lifecycle order) and builds the
     * level the flow points at. The dev leak check samples in between, when nothing level-owned exists.
     */
    private reset() {
        this.perf?.beginReset();
        this.lifecycle.rebuild(() => this.leakCheck?.sampleReset());
        this.perf?.endReset();
    }

    private tearDownContainersInOrder() {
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

    private setUpContainersInOrder() {
        // Add the world container as a big container that will hold the entire world with all its entities and layer
        // that can mimic having a camera, serving as a big carpet that can slide around above the stage.
        this.app.stage.addChild(this.worldContainer); // Added directly to the stage

        // We may want lights off to start with
        this.lightsContainer.visible = Config.Debug.showLights && (this.perf?.lightsOn ?? true);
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
    private applyPerfLayers() {
        if (!this.perf) return;
        const hidden = this.perf.hiddenLayer;
        this.lightmapSprite.visible = hidden !== 'lightmap';
        this.wallsContainer.visible = hidden !== 'walls';
        this.entityContainerGroup.visible = hidden !== 'entities';
        this.lidarContainer.visible = hidden !== 'lidar';
    }
    
    /**
     * Called every frame. Steps physics, updates entities, and handles camera movement.
     * @param {number} deltaTime - Time since the last frame, in seconds.
     */
    update(deltaTime: number) { 
        const perf = this.perf; // null in normal play: every `perf?.` below is a single null check
        perf?.beginFrame();

        // Poll gamepad first so edge-triggered button state is fresh for this frame
        this.inputManager.pollGamepad();
        if (this.inputManager.anyGamepadButtonJustPressed()) AudioManager.instance.nudge();

        // Handle debugging input
        this.debugOverlay.handleDebugInput();

        // Handle input, as this might affect the physics
        this.updateFromInput(deltaTime);
        perf?.lap(PerfStage.Input);

        // Update and step the physics
        this.physicsManager?.update();
        if (!this.flow.isPhysicsHeld()) this.world!.step(deltaTime);

        // An exit contact from inside the step starts the transition (must happen after world.step)
        if (this.flow.beginExitTransition()) void this.beginTransition();

        // Overlay is fully opaque: swap the level out of sight. takeSwap() advances practice first
        // (next room, or hand off to normal procedural play after the last one).
        if (this.flow.takeSwap()) {
            perf?.skipFrame();
            this.reset();
            void this.finishTransition();
            return;
        }
        perf?.lap(PerfStage.Physics);
    
        // Update level 
        // (For player, dynamic entities, static entities with effect, dynamic geometry, etc)
        this.level!.update(deltaTime);
        perf?.lap(PerfStage.Level);

        // Update particle effects
        ParticleEffectManager.instance.update(deltaTime);
        perf?.lap(PerfStage.Particles);

        // Update LIDAR
        this.lidarManager.update(deltaTime);
        perf?.lap(PerfStage.LidarUpdate);

        // Update camera
        this.cameraManager.updateCamera(deltaTime);
        perf?.lap(PerfStage.Camera);

        // Update and render the lights (`?perf` can switch them off entirely to measure their cost)
        if (!perf || perf.lightsOn) {
            this.lightRenderPipeline.updateAndRenderLights(
                this.cameraManager.getCameraOffset(),
                this.viewportWidth,
                this.viewportHeight,
                this.cameraManager.getScale()
            );
        }
        perf?.lap(PerfStage.Lights);
        if (perf && perf.lightsOn) {
            // Already measured inside the pipeline: shown as sub-lines under "lights", not timed again
            perf.record(PerfStage.Raycast, this.lightRenderPipeline.getRaycastTime());
            perf.record(PerfStage.LightRender, this.lightRenderPipeline.getLightRenderTime());
        }

        // Apply/clear the player-view mask on entity containers (must run after lights update the polygon)
        this.maskingSystem.updatePlayerViewMask();
        perf?.lap(PerfStage.Masking);

        // Render LIDAR (uses camera offset, same as lights)
        this.lidarManager.render(this.lidarContainer);
        perf?.lap(PerfStage.LidarRender);

        // Re-seed the CRT noise every frame
        if (this.postFx.crtEnabled) this.postFx.seed = Math.random();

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
        if (this.flow.isInputLocked()) {
            this.inputManager.update();
            return;
        }

        if (actions.cycleSkin) {
            SkinManager.instance.cycleNext();
        }

        // Zoom (ignored during the intro and transitions by the guard above)
        if (actions.zoomReset) this.cameraManager.resetZoom();
        this.cameraManager.applyZoomInput(actions.zoomImpulse + actions.zoomRate * Config.Camera.Zoom.keyRatePerSecond * deltaTime);

        this.player.handleInput(actions, { levelPosition, playerScreenPos, scale });

        // Reset flags
        this.inputManager.update();
    }

    /**
     * Handles window resize events.
     * 
     * Stores the new viewport size, recreates the lightmap render texture and resizes the lightmap sprite and
     * transparent background rect to match, then snaps the camera back onto the player.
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

    /**
     * Recreates the lightmap texture. Its size is viewport * the `?perf` lightmap scale (1 in normal play);
     * the sprite stays viewport-sized, so a smaller texture is simply upscaled. The pipeline draws the
     * lights at zoom * scale to match (see LightRenderPipeline.setLightmapScale).
     */
    private resizeTexturesAndGraphicalElements(width: number, height: number) {
        const scale = this.perf?.lightmapScale ?? 1;
        const texWidth = Math.max(1, Math.round(width * scale));
        const texHeight = Math.max(1, Math.round(height * scale));

        // Recreate the lightmap texture to avoid artifacts
        if (this.lightmapTexture) {
            this.lightmapTexture.destroy(true);
        }
        this.lightmapTexture = PIXI.RenderTexture.create({ width: texWidth, height: texHeight });
        this.lightRenderPipeline.setLightmapTexture(this.lightmapTexture);
        this.lightmapSprite.texture = this.lightmapTexture;
        this.lightmapSprite.width = width;
        this.lightmapSprite.height = height;
        this.lightmapSprite.anchor.set(0, 0); // Ensure anchor is top-left

        // Resize backgrounds or overlays used for various post processing effects (and other things)
        if (this.transparentBgRect) {
            this.transparentBgRect.width = texWidth;
            this.transparentBgRect.height = texHeight;
        }  
    }

    /** A `?perf` overlay toggle changed: re-apply just that part of the game. */
    private onPerfToggle(toggle: PerfToggle) {
        if (!this.perf) return;
        switch (toggle) {
            case 'filters':
                this.applyFilterPreset(SkinManager.instance.getActiveSkin());
                break;
            case 'lights':
                this.lightsContainer.visible = Config.Debug.showLights && this.perf.lightsOn;
                break;
            case 'layers':
                this.applyPerfLayers();
                break;
            case 'lightmap':
                this.lightRenderPipeline.setLightmapScale(this.perf.lightmapScale);
                this.resizeTexturesAndGraphicalElements(this.viewportWidth, this.viewportHeight);
                break;
        }
    }

    /** Low-rate counters for the `?perf` overlay (4 Hz): reads live objects, never per-frame work. */
    private perfSample(): PerfSample {
        const lights = this.lightRenderPipeline.getLightUpdateStats();
        const lidar = this.lidarManager.getDebugCounts();
        const particles = ParticleEffectManager.instance.getParticleCounts();
        const effects = ParticleEffectManager.instance.getDebugCounts();
        const practice = this.flow.practiceProgress();
        const seed = this.level?.getSeed() ?? '';
        return {
            lightsTotal: lights.activeLightCount,
            lightsCulled: lights.culledLightCount,
            // Each drawn light adds its sprite and mask to the scratch container
            lightsDrawn: this.perf?.lightsOn ? Math.floor(this.tempLightmapContainer.children.length / 2) : 0,
            glowSegments: lidar.glowSegments,
            glowPoints: lidar.glowPoints,
            particlesAlive: particles.alive,
            particlesCapacity: particles.capacity,
            effectsActive: effects.active,
            effectsPooled: effects.pooled,
            entities: this.preEntitiesContainer.children.length
                + this.entitiesContainer.children.length
                + this.postEntitiesContainer.children.length,
            zoom: this.cameraManager.getScale(),
            viewWidth: this.viewportWidth,
            viewHeight: this.viewportHeight,
            levelLabel: `${practice ? `practice ${practice.index + 1}` : `depth ${this.currentDepth()}`} ${seed.slice(0, 12)}`,
            debugTextOn: Config.Debug.showDebugText,
        };
    }
}
