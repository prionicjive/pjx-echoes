import type { SkinPreset } from '../config/SkinsConfig';
import * as PIXI from 'pixi.js';
import planck from 'planck';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import { InputManager } from '../input/InputManager.ts';
import { MenuPad } from '../input/MenuPad.ts';
import type { MenuIntent } from '../input/MenuNav.ts';
import { Level } from '../level/Level.ts';
import { LightManager } from '../light/LightManager.ts';
import { ParticleEffectManager } from '../particles/ParticleEffectManager.ts';
import { LevelFactory } from '../level/LevelFactory.ts';
import type { LevelServices } from '../level/LevelContext.ts';
import { buildPracticeBlueprint, buildProcGenBlueprint } from '../level/LevelBlueprint.ts';
import { DepthSummary, resolveProcGenForDepth } from '../utils/DepthScaling.ts';
import { PhysicsManager } from '../physics/PhysicsManager';
import { LidarManager } from '../lidar/LidarManager.ts';
import { DebugOverlay } from './DebugOverlay.ts';
import { createDebugFlags, type DebugFlags } from './DebugFlags.ts';
import { MaskingSystem } from './MaskingSystem.ts';
import { CameraManager } from './CameraManager.ts';
import { LightRenderPipeline } from './LightRenderPipeline.ts';
import { CollisionDispatcher } from './CollisionDispatcher.ts';
import { SkinManager } from './SkinManager.ts';
import { AudioManager } from '../audio/AudioManager.ts';
import type { TransitionOverlay } from './TransitionOverlay.ts';
import { TransitionDirector } from './TransitionDirector.ts';
import { GameFlow, type SentryProgress } from './GameFlow.ts';
import { caveDebugLine } from './FlowLabels.ts';
import { LevelLifecycle, LEVEL_STEP_ORDER, type LevelStepName, type LifecycleStep, type LevelBound, type LevelSession } from './LevelLifecycle.ts';
import { Emitter, type Unsubscribe } from './Emitter.ts';
import { StageLayers } from './StageLayers.ts';
import { PostFx } from './PostFx.ts';
import { SafeStorage } from '../storage/SafeStorage.ts';
import { DEFAULT_MODE_SETTINGS, MODE_SETTINGS_KEY, ModeSettings, sanitizeModeSettings } from '../storage/ModeSettings.ts';
import { SentryReward } from './SentryReward.ts';
import { sampleWorldPerf } from './WorldPerfProbe.ts';
import { LeakCheck } from '../dev/LeakCheck.ts';
import { PerfOverlay, PerfStage, PerfToggle } from '../dev/PerfOverlay.ts';

/** One level step's hooks; the step's name and position come from LEVEL_STEP_ORDER. */
type StepHooks = Omit<LifecycleStep, 'name'>;

/**
 * The game loop, input routing, level build wiring and level attach/detach coordination. Everything else is
 * delegated: the PIXI stage + resize (StageLayers), Bloom/CRT (PostFx), exit transitions
 * (TransitionDirector), the Sentry reward (SentryReward) and session state (GameFlow).
 */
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

    // PIXI stage: containers, render order, lightmap texture/sprite, debug text, window resize
    private readonly stage: StageLayers;

    // Bloom + CRT filter, skin filter look and the `?perf` filter toggles
    private readonly postFx: PostFx;

    // Subsystems
    private collisionDispatcher!: CollisionDispatcher;
    private cameraManager!: CameraManager;
    private readonly maskingSystem: MaskingSystem;
    private lightRenderPipeline!: LightRenderPipeline;
    // `?debug` only: null in normal play, where no debug key does anything and no debug text exists (docs/performance.md)
    private debugOverlay: DebugOverlay | null = null;
    private readonly debug: DebugFlags;

    /** Persisted modes (Hardcore Mode): the intro's Modes drawer (`ModesDrawer`) binds here; `?debug` key 4 toggles it too. */
    readonly modeSettings = new ModeSettings(
        new SafeStorage(MODE_SETTINGS_KEY, DEFAULT_MODE_SETTINGS, sanitizeModeSettings),
    );

    // LIDAR
    private lidarManager: LidarManager = new LidarManager();

    // Sentry-collection reward (HUD pips + glowy-borders-only map reveal); the count itself lives in GameFlow
    private readonly sentries: SentryReward;
    private depthSentryTarget = 0; // Depth-scaled target for the current procedural cave
    // Resolved depth-scaling summary of the current procedural cave (null in practice rooms), for the debug overlay
    private caveSummary: DepthSummary | null = null;

    // Session / flow state (intro hold, play, exit transitions, menu, practice progression, Sentry count,
    // one-shot `?seed=` override): pure and unit-tested. The physics step only runs while the intro is
    // closed, so sentries can't drift into the idle player behind the menu. Practice rooms never touch
    // saved progress (levelsCompleted / lastSeed).
    private readonly flow = new GameFlow({
        practiceRoomCount: Config.Practice.rooms.length,
        seedOverride: new URLSearchParams(window.location.search).get('seed'),
    });
    // Level-exit transition: overlay + music sequencing on top of the flow
    private readonly transitions: TransitionDirector;
    private readonly lidarFired = new Emitter();
    private readonly inputLockChanged = new Emitter<boolean>(); // HUD visibility
    private readonly pauseRequested = new Emitter();            // Esc / Start during play
    private readonly menuIntent = new Emitter<MenuIntent>();    // Gamepad menu input while the intro is open
    private readonly menuPad = new MenuPad(Config.Intro.nav);
    private menuOpen = false; // The intro was open last frame (MenuPad is re-armed on every open)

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

        // import.meta.env.DEV is false in production builds, so the leak check is compiled out there
        this.leakCheck = import.meta.env.DEV && LeakCheck.isRequested()
            ? new LeakCheck(app.renderer as PIXI.Renderer, () => {
                const fx = ParticleEffectManager.instance.getDebugCounts();
                return { lights: LightManager.instance.getLightCount(), effects: fx.active, pooled: fx.pooled };
            })
            : null;

        // `?debug`: the read-only flags every subsystem reads; only the DebugOverlay gets the writer (null without `?debug`)
        const { flags, toggles } = createDebugFlags(window.location.search);
        this.debug = flags;

        // Created before the filters and the first level so their toggles and build marks are seen.
        // The sample callback only runs from the overlay's 4 Hz interval, after construction.
        this.perf = PerfOverlay.create(app, () => sampleWorldPerf({
            perf: this.perf!, stage: this.stage, lightPipeline: this.lightRenderPipeline, lidar: this.lidarManager,
            camera: this.cameraManager, particles: this.levelServices.particles,
            practice: this.flow.practiceProgress(), depth: this.currentDepth(), seed: this.level?.getSeed() ?? '',
            debug: this.debug,
        }), toggle => this.onPerfToggle(toggle), {
            // With `?debug` too, the PIXI debug text owns the top-left, so the perf panel docks bottom-right
            anchorRight: flags.enabled,
            lightsHidden: () => !flags.showLights,
        });

        // Input lock flips (intro, exits, menu) drive the HUD
        this.flow.onInputLockChanged(locked => this.inputLockChanged.emit(locked));

        // Initialize input manager
        this.inputManager = new InputManager(app.canvas);

        // Every PIXI container, the lightmap texture/sprite and the window resize listener
        this.stage = new StageLayers(app, this.perf, this.debug);
        this.sentries = new SentryReward(this.flow, this.stage.mapRevealContainer, this.levelServices.audio);

        // Collision dispatcher: needs the entity containers, so it is built after StageLayers
        this.collisionDispatcher = new CollisionDispatcher({
            debug: this.debug,
            preEntitiesContainer: this.stage.preEntitiesContainer,
            postEntitiesContainer: this.stage.postEntitiesContainer,
            // Exit contact: counted once (repeat contacts and contacts mid-transition are refused by the flow);
            // the transition itself starts after world.step()
            onExitReached: () => {
                if (!this.flow.requestExit()) return;
                if (this.flow.practiceIndex === null) SkinManager.instance.recordLevelCompleted();
                this.levelServices.audio.playSfx('exit');
            },
            onSentryCollected: () => this.sentries.onPickup(this.level, this.player),
            // Anti sting: a micro-shake, but never while a transition is covering the cave
            onAntiCollected: () => { if (this.flow.acceptsGameplayEvents()) this.cameraManager.shake(); },
        });

        // LIDAR SFX plays only when a pulse actually starts (not on cooldown no-ops)
        this.lidarManager.onFired = () => {
            this.levelServices.audio.playSfx('lidar');
            this.lidarFired.emit();
        };

        // Camera manager (moves the world container, keeps the lights container viewport-aligned)
        this.cameraManager = new CameraManager(this.stage.worldContainer, this.stage.lightsContainer, () => this.stage.viewport());

        // Light render pipeline (renders into the stage's lightmap texture)
        this.lightRenderPipeline = new LightRenderPipeline(
            this.app.renderer as PIXI.Renderer,
            this.stage.tempLightmapContainer,
            this.stage.lightmapTexture,
            this.stage.transparentBgRect,
            this.stage.playerLightPolygonMask,
            this.modeSettings,
        );
        // Hardcore Mode: soft player-view mask on the entity layers, following the persisted setting
        this.maskingSystem = new MaskingSystem(
            this.stage.entityContainerGroup,
            this.stage.lightmapSprite,
            () => this.lightRenderPipeline.getHardcorePeak(),
        );
        this.maskingSystem.setEnabled(this.modeSettings.hardcore);
        this.modeSettings.onChange(({ hardcore }) => this.maskingSystem.setEnabled(hardcore));

        // Resize / `?perf` lightmap scale recreate the texture; a window resize then snaps the camera back onto the player
        this.stage.onLightmapChanged(({ texture, scale }) => {
            this.lightRenderPipeline.setLightmapScale(scale);
            this.lightRenderPipeline.setLightmapTexture(texture);
        });
        this.stage.onResized(() => this.cameraManager.instantlyCenterCamera());

        // Create post-processing and apply the saved skin's filter look
        this.postFx = new PostFx(this.stage.worldContainer, this.perf);
        this.postFx.applySkin(SkinManager.instance.getActiveSkin());

        // Live skin changes (preview key, future cosmetics UI) restyle the player and filters in place
        SkinManager.instance.onSkinChanged(skin => this.applySkin(skin));

        // `?debug` keys + debug text (reads its stats from the subsystems it is given)
        if (toggles && this.stage.debugText) this.debugOverlay = new DebugOverlay({
            debugText: this.stage.debugText,
            inputManager: this.inputManager,
            toggles,
            syncLightsVisibility: () => {
                this.stage.syncLightsVisibility();
                this.perf?.syncControls(); // the `?perf` Lights button shows HIDDEN while key 1 hides the layer
            },
            syncMapRevealVisibility: () => this.stage.syncMapRevealVisibility(),
            worldContainer: this.stage.worldContainer,
            lightPipeline: this.lightRenderPipeline,
            modeSettings: this.modeSettings,
            audio: this.levelServices.audio,
            caveLine: () => caveDebugLine(this.caveSummary, this.flow.practiceProgress(), this.currentDepth()),
            skinName: () => SkinManager.instance.getActiveSkin().name,
        });

        this.transitions = new TransitionDirector({
            flow: this.flow,
            overlay,
            audio: this.levelServices.audio,
            currentDepth: () => this.currentDepth(),
            swapLevel: () => {
                this.perf?.skipFrame();
                this.reset();
            },
            onRevealed: () => this.inputManager.clearState(),
        });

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
     * Resulting teardown: session, debug overlay, light pipeline, camera, collisions, level,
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
                    this.sentries.clearReveal(); // kills the map reveal's timeline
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
            lightPipeline: bind(this.lightRenderPipeline),
            debugOverlay: this.debugOverlay ? bind(this.debugOverlay) : { attach: () => {}, detach: () => {} },
            session: {
                attach: () => {
                    // Sentry target for this cave: configured value, clamped to the Sentries that spawned
                    const room = this.currentPracticeRoom();
                    this.sentries.beginCave(room ? room.sentryTarget : this.depthSentryTarget, this.level!.getInitialSentryCount());
                },
                detach: () => this.sentries.endCave(),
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
            debug: this.debug,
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

    private applySkin(skin: SkinPreset) {
        this.player?.applySkin(skin);
        this.postFx.applySkin(skin);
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

    /** Subscribe to the pause shortcut (Esc / gamepad Start) pressed during normal play. */
    onPauseRequested(cb: () => void): Unsubscribe {
        return this.pauseRequested.on(cb);
    }

    /** Subscribe to gamepad menu input (moves, A / B / Start) while the intro or pause menu is open. */
    onMenuIntent(cb: (intent: MenuIntent) => void): Unsubscribe {
        return this.menuIntent.on(cb);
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
        return this.sentries.onProgress(cb);
    }

    getSentryProgress(): SentryProgress {
        return this.sentries.progress();
    }

    /** Depth of the cave being entered (levels completed so far + 1). */
    private currentDepth(): number {
        return SkinManager.instance.getLevelsCompleted() + 1;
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
        if (this.inputManager.anyGamepadButtonJustPressed()) this.levelServices.audio.nudge();
        this.pollMenuInput();

        // Handle debugging input (`?debug` only)
        this.debugOverlay?.handleDebugInput();

        // Handle input, as this might affect the physics
        this.updateFromInput(deltaTime);
        perf?.lap(PerfStage.Input);

        // Update and step the physics
        this.physicsManager?.update();
        if (!this.flow.isPhysicsHeld()) this.world!.step(deltaTime);

        // Exit transition (must run after world.step): starts the cover on a fresh exit; once covered it swaps
        // the level (old one gone, so skip the rest of this frame)
        if (this.transitions.afterPhysicsStep()) return;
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
            const viewport = this.stage.viewport();
            this.lightRenderPipeline.updateAndRenderLights(
                this.cameraManager.getCameraOffset(),
                viewport.width,
                viewport.height,
                this.cameraManager.getScale()
            );
        } else if (this.modeSettings.hardcore) {
            // `?perf` Lights off: Hardcore's entity filter must not read the last lit frame (it would stay put on screen)
            this.lightRenderPipeline.clearLightmap();
        }
        perf?.lap(PerfStage.Lights);
        if (perf && perf.lightsOn) {
            // Already measured inside the pipeline: shown as sub-lines under "lights", not timed again
            perf.record(PerfStage.Raycast, this.lightRenderPipeline.getRaycastTime());
            perf.record(PerfStage.LightRender, this.lightRenderPipeline.getLightRenderTime());
        }

        // Render LIDAR (uses camera offset, same as lights)
        this.lidarManager.render(this.stage.lidarContainer);
        perf?.lap(PerfStage.LidarRender);

        // Re-seed the CRT noise every frame
        this.postFx.reseedNoise();

        // Update debug text (`?debug` only)
        if (this.debugOverlay && this.debug.showDebugText) {
            this.debugOverlay.updateDebugText();
        }
    }

    /**
     * While the intro / pause menu is open (boot or menu), turns the gamepad into menu intents for the overlay.
     * `MenuPad` is armed on the frame the menu opens so a button still held from the press that opened it
     * (Start) or a tilted stick cannot act until it is released.
     */
    private pollMenuInput() {
        if (!this.flow.isPhysicsHeld()) {
            this.menuOpen = false;
            return;
        }
        const pad = this.inputManager.getGamepadState();
        if (!this.menuOpen) this.menuPad.arm(pad);
        this.menuOpen = true;
        for (const intent of this.menuPad.update(pad, performance.now())) this.menuIntent.emit(intent);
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
            this.levelServices.audio.toggleMute();
        }

        // Discard all other input during transitions (and drain edge flags so nothing buffers)
        if (this.flow.isInputLocked()) {
            this.inputManager.update();
            return;
        }

        // Esc / Start: the owner opens the pause menu (same path as the HUD Title button). Nothing else acts this frame.
        if (actions.pause) {
            this.pauseRequested.emit();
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

    /** A `?perf` overlay toggle changed: re-apply just that part of the game (immediately, never debounced). */
    private onPerfToggle(toggle: PerfToggle) {
        if (!this.perf) return;
        if (toggle === 'filters') this.postFx.applySkin(SkinManager.instance.getActiveSkin());
        else this.stage.applyPerfToggle(toggle); // lights / layers / lightmap scale
    }
}
