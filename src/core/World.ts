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
import { StageLayers } from './StageLayers.ts';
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

    // PIXI stage: containers, render order, lightmap texture/sprite, masks, debug text, debounced resize
    private readonly stage: StageLayers;

    private postFx!: BloomCrtFilter;
    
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
    private readonly mapRevealLayer: MapRevealLayer;
    private depthSentryTarget = 0; // Depth-scaled target for the current procedural cave
    // Resolved depth-scaling summary of the current procedural cave (null in practice rooms), for the debug overlay
    private caveSummary: DepthSummary | null = null;
    private readonly sentryProgress = new Emitter<SentryProgress>();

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

        // Every PIXI container, the lightmap texture/sprite and the debounced resize listener
        this.stage = new StageLayers(app, this.perf);
        this.mapRevealLayer = new MapRevealLayer(this.stage.mapRevealContainer);

        // Collision dispatcher: needs the entity containers, so it is built after StageLayers
        this.collisionDispatcher = new CollisionDispatcher({
            preEntitiesContainer: this.stage.preEntitiesContainer,
            postEntitiesContainer: this.stage.postEntitiesContainer,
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

        // Masking system (player-view mask Graphics and the entity container group live in StageLayers)
        this.maskingSystem = new MaskingSystem(
            this.stage.playerViewMask,
            this.stage.playerLightPolygonMask,
            this.stage.entityContainerGroup
        );

        // Camera manager (moves the world container, keeps the lights container viewport-aligned)
        this.cameraManager = new CameraManager(this.stage.worldContainer, this.stage.lightsContainer, () => this.stage.viewport());

        // Light render pipeline (renders into the stage's lightmap texture)
        this.lightRenderPipeline = new LightRenderPipeline(
            this.app.renderer as PIXI.Renderer,
            this.stage.tempLightmapContainer,
            this.stage.lightmapTexture,
            this.stage.transparentBgRect,
            this.stage.playerLightPolygonMask
        );
        // Resize / `?perf` lightmap scale recreate the texture; a window resize then snaps the camera back onto the player
        this.stage.onLightmapChanged(({ texture, scale }) => {
            this.lightRenderPipeline.setLightmapScale(scale);
            this.lightRenderPipeline.setLightmapTexture(texture);
        });
        this.stage.onResized(() => this.cameraManager.instantlyCenterCamera());

        // Create post-processing and apply the saved skin's filter look
        this.initializePostProcessingFilters();
        this.applyFilterPreset(SkinManager.instance.getActiveSkin());

        // Live skin changes (preview key, future cosmetics UI) restyle the player and filters in place
        SkinManager.instance.onSkinChanged(skin => this.applySkin(skin));

        // Initialize debug overlay (depends on debugText, inputManager, lidarManager)
        this.debugOverlay = new DebugOverlay(
            this.stage.debugText,
            this.inputManager,
            this.stage.lightsContainer,
            () => ({ x: this.stage.worldContainer.x, y: this.stage.worldContainer.y }),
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
                attach: () => this.stage.attach(),
                detach: () => this.stage.detach(),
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
            containers: this.stage.levelContainers(),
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

    private initializePostProcessingFilters() {
        // Bloom + CRT as ONE filter (see BloomCrtFilter): two chained filters cost an extra full-resolution pass
        const { kernels, halfRes, halfKernels, halfPixelSize, ...bloomOptions } = FiltersConfig.bloom;
        this.postFx = new BloomCrtFilter({ ...bloomOptions, ...FiltersConfig.crt, kernels });
        if (halfRes) this.postFx.setBlurResolution(2, halfKernels, halfPixelSize);

        // Apply bloom and CRT to the world (We might not want any of this on UI layer)
        this.stage.worldContainer.filters = [this.postFx];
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
        this.stage.worldContainer.filters = fx.enabled ? [fx] : [];
    }

    private applySkin(skin: SkinPreset) {
        this.player?.applySkin(skin);
        this.applyFilterPreset(skin);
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
                this.stage.viewport().width,
                this.stage.viewport().height,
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
        this.lidarManager.render(this.stage.lidarContainer);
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

        const levelPosition = { x: this.stage.worldContainer.x, y: this.stage.worldContainer.y };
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

    /** A `?perf` overlay toggle changed: re-apply just that part of the game. */
    private onPerfToggle(toggle: PerfToggle) {
        if (!this.perf) return;
        switch (toggle) {
            case 'filters':
                this.applyFilterPreset(SkinManager.instance.getActiveSkin());
                break;
            default:
                this.stage.applyPerfToggle(toggle); // lights / layers / lightmap scale, applied immediately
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
            lightsDrawn: this.perf?.lightsOn ? this.stage.drawnLightCount() : 0,
            glowSegments: lidar.glowSegments,
            glowPoints: lidar.glowPoints,
            particlesAlive: particles.alive,
            particlesCapacity: particles.capacity,
            effectsActive: effects.active,
            effectsPooled: effects.pooled,
            entities: this.stage.entityCount(),
            zoom: this.cameraManager.getScale(),
            viewWidth: this.stage.viewport().width,
            viewHeight: this.stage.viewport().height,
            levelLabel: `${practice ? `practice ${practice.index + 1}` : `depth ${this.currentDepth()}`} ${seed.slice(0, 12)}`,
            debugTextOn: Config.Debug.showDebugText,
        };
    }
}
