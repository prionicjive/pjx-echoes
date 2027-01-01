import type { SkinPreset } from '../config/SkinsConfig';
import * as PIXI from 'pixi.js';
import planck from 'planck';
import { Config } from '../config/Config.ts';
import { EntityType } from '../entities/types.ts';
import { Player } from '../entities/Player.ts';
import { InputManager } from '../input/InputManager.ts';
import { MenuPad } from '../input/MenuPad.ts';
import type { MenuIntent } from '../input/MenuNav.ts';
import { Level } from '../level/Level.ts';
import { Light } from '../light/Light.ts';
import { LightManager } from '../light/LightManager.ts';
import { ParticleEffectManager } from '../particles/ParticleEffectManager.ts';
import type { LevelServices } from '../level/LevelContext.ts';
import { PhysicsManager } from '../physics/PhysicsManager';
import { FixedStepClock } from '../physics/FixedStep.ts';
import { worldToScreenPx } from '../physics/movementForce';
import { LidarManager } from '../lidar/LidarManager.ts';
import { pulseStyleFor } from '../config/LidarConfig.ts';
import { EdgeRevealLayer } from '../lidar/EdgeRevealLayer.ts';
import { createDebugFlags, type DebugFlags } from './DebugFlags.ts';
import { MaskingSystem } from './MaskingSystem.ts';
import { CameraManager } from './CameraManager.ts';
import { LightRenderPipeline } from './LightRenderPipeline.ts';
import { CollisionDispatcher } from './CollisionDispatcher.ts';
import { CaveSession } from './CaveSession.ts';
import { SkinManager } from './SkinManager.ts';
import { AudioManager } from '../audio/AudioManager.ts';
import type { TransitionOverlay } from './TransitionOverlay.ts';
import { TransitionDirector } from './TransitionDirector.ts';
import { GameFlow } from './GameFlow.ts';
import { caveDebugLine } from './FlowLabels.ts';
import { LevelLifecycle, LEVEL_STEP_ORDER, type LevelStepName, type LifecycleStep, type LevelBound, type LevelSession } from './LevelLifecycle.ts';
import { Emitter, type Unsubscribe } from './Emitter.ts';
import { StageLayers } from './StageLayers.ts';
import { PostFx } from './PostFx.ts';
import { easePresence, presenceTarget } from '../level/StalkerPresence.ts';
import { createLightDrain, stepLightDrain, stingLightDrain, type LightDrainFrame } from '../light/LightDrain.ts';
import { SafeStorage } from '../storage/SafeStorage.ts';
import { buildCaveLink, parseCaveLink, parseVisitParams, type CaveKeyParams } from './CaveLink.ts';
import { DEFAULT_SAVE_PROGRESS, LEGACY_SAVE_KEY, SAVE_PROGRESS_KEY, SaveProgress, sanitizeProgress } from '../storage/SaveProgress.ts';
import { DEFAULT_MODE_SETTINGS, MODE_SETTINGS_KEY, ModeSettings, sanitizeModeSettings } from '../storage/ModeSettings.ts';
import { CONTROL_SETTINGS_KEY, ControlSettings, DEFAULT_CONTROL_SETTINGS, sanitizeControlSettings } from '../storage/ControlSettings.ts';
import { SentryReward } from './SentryReward.ts';
import { Coach, type CoachView } from './Coach.ts';
import { PulsePrompt } from './PulsePrompt.ts';
import { memorySeenStore, tutorialRequired } from './CoachRules.ts';
import { DEFAULT_ONBOARDING, ONBOARDING_KEY, OnboardingProgress, sanitizeOnboarding } from '../storage/OnboardingProgress.ts';
import { MapRevealLayer } from '../lidar/MapRevealLayer.ts';
import { sampleWorldDebug } from './WorldDebugProbe.ts';
import { LeakCheck } from '../dev/LeakCheck.ts';
import { DebugOverlay, PerfStage, type OverlayToggle } from '../dev/DebugOverlay.ts';

/** One level step's hooks; the step's name and position come from LEVEL_STEP_ORDER. */
type StepHooks = Omit<LifecycleStep, 'name'>;

/**
 * The game loop, input routing, level build wiring and level attach/detach coordination. Everything else is
 * delegated: the PIXI stage + resize (StageLayers), Bloom/CRT (PostFx), exit transitions
 * (TransitionDirector), the Sentry reward (SentryReward) and session state (GameFlow).
 */
export class World {
    private app: PIXI.Application;
    /** The camera's visible world rect, reused every frame for particle culling (#149). */
    private readonly particleView = { x: 0, y: 0, width: 0, height: 0 };
    /** Wall chunks hidden last frame (`?debug`). */
    private wallsCulled = 0;

    // Physics related
    private physicsManager: PhysicsManager | null = null;
    private world: planck.World | null = null;
    /** Fixed 60 Hz physics steps per frame and the render interpolation alpha (T14, `PhysicsConfig.Step`). */
    private readonly clock = new FixedStepClock(
        1 / Config.Physics.Step.hz, Config.Physics.Step.maxSubSteps, Config.Physics.Step.snapMs / 1000,
    );

    // Input related
    private inputManager: InputManager;

    // The cave being played: its Level and Player, depth, and the per-cave rules (light out, Wander switch, Stalker clear)
    private readonly cave: CaveSession;

    // PIXI stage: containers, render order, lightmap texture/sprite, window resize
    private readonly stage: StageLayers;

    // Bloom + CRT filter, skin filter look and the `?debug` filter toggles
    private readonly postFx: PostFx;
    /** Eased 0..1 nearness of the closest Stalker (#143, `StalkerPresence`): extra CRT grain. */
    private stalkerPresence = 0;
    /** Critical-light color drain (#255): eased state and this frame's output (reused, no allocation). */
    private readonly lightDrain = createLightDrain();
    private readonly lightDrainFrame: LightDrainFrame = { saturation: 0, darken: 0 };

    // Subsystems
    private collisionDispatcher!: CollisionDispatcher;
    private cameraManager!: CameraManager;
    private readonly maskingSystem: MaskingSystem;
    private lightRenderPipeline!: LightRenderPipeline;
    private readonly debug: DebugFlags;

    /** A shared link's tutorial skip and modes (`&skip=tutorial&wander=1&sight=full`): this visit only, never saved. */
    private readonly visit = parseVisitParams(window.location.search);

    /** Persisted modes (Full Sight, Sentry Echoes): the intro's Modes drawer (`ModesDrawer`) binds here; the `?debug` Masked button toggles masking too. */
    readonly modeSettings = new ModeSettings(
        new SafeStorage(MODE_SETTINGS_KEY, DEFAULT_MODE_SETTINGS, sanitizeModeSettings),
        this.visit.modes,
    );
    /** Run progress (caves completed, last seed; ARCH-6): migrated once from the old combined skin save. */
    readonly saveProgress = new SaveProgress(
        new SafeStorage(SAVE_PROGRESS_KEY, DEFAULT_SAVE_PROGRESS, sanitizeProgress, LEGACY_SAVE_KEY),
    );
    /** Per-device control schemes (#142): the Modes drawer's Controls rows write them, `getActions` reads them each frame. */
    readonly controlSettings = new ControlSettings(
        new SafeStorage(CONTROL_SETTINGS_KEY, DEFAULT_CONTROL_SETTINGS, sanitizeControlSettings),
    );

    /** Onboarding (#256): tutorial finished (saved), and the tips already shown on this device. */
    readonly onboarding = new OnboardingProgress(
        new SafeStorage(ONBOARDING_KEY, DEFAULT_ONBOARDING, sanitizeOnboarding),
    );
    /** Tutorial finished in this page's session (ends a `?debug&firstrun` first run). */
    private tutorialDoneThisSession = false;
    /** The onboarding cues (tags, moment lines, guided room notes); built after the `?debug` parse. */
    private readonly coach: Coach;
    /** How to pulse, in the words of the device in use, until the first pulse (#256). */
    private readonly pulsePrompt = new PulsePrompt();
    /** Bumped on every cave build, so the coach knows a new cave began; its per-frame view is reused. */
    private caveSerial = 0;
    private readonly coachView: CoachView = {
        playing: false, caveSerial: 0, level: null, player: null, tutorialIndex: null, fading: false, sentriesCollected: 0, sentryTarget: 0,
    };

    // LIDAR
    private lidarManager: LidarManager;
    // Sentry Echoes (Modes drawer): brief purple glows where Sentries hit walls, drawn in the LIDAR layer
    private readonly edgeReveals = new EdgeRevealLayer();

    // Sentry-collection reward (HUD pips + glowy-borders-only map reveal); the count itself lives in GameFlow
    private readonly sentries: SentryReward;
    /** The glowing-border map reveal of the Sentry reward, once per cave. */
    private readonly mapReveal: MapRevealLayer;

    // Session / flow state (intro hold, play, exit transitions, menu, tutorial progression, Sentry count,
    // one-shot `?seed=` / `?debug&depth=` overrides): pure and unit-tested. The physics step only runs while the
    // intro is closed, so sentries can't drift into the idle player behind the menu. Tutorial rooms never touch
    // saved progress (levelsCompleted / lastSeed). Built in the constructor, after the `?debug` parse.
    private readonly flow: GameFlow;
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
        skins: SkinManager.instance,
    };

    // `?debug` overlay (docs/performance.md): null in normal play, where it costs one null check per timed stage
    private readonly debugOverlay: DebugOverlay | null;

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
        const debugSetup = createDebugFlags(window.location.search);
        this.debug = debugSetup.flags;
        // #152: retained LIDAR glows are one mesh; the `?debug` Glow button brings back the stroked chunks per level
        this.lidarManager = new LidarManager(() => this.debug.lidarGlowStrokes, pulseStyleFor(this.debug.lidarPalette));
        // A cave link (`?seed=&depth=`, #145) or `?debug&depth=`: one-shot, for the first procedural cave only
        const caveLink = parseCaveLink(window.location.search);
        this.flow = new GameFlow({
            tutorialRoomCount: Config.Tutorial.rooms.length,
            seedOverride: caveLink.seed,
            depthOverride: caveLink.depth ?? debugSetup.depthOverride,
            linkDepth: caveLink.depth,
        });
        this.cave = new CaveSession({
            flow: this.flow,
            modeSettings: this.modeSettings,
            saveProgress: this.saveProgress,
            services: this.levelServices,
            zoomOutTo: zoom => this.cameraManager.zoomOutTo(zoom),
        });

        // Created before the filters and the first level so their toggles and build marks are seen.
        // The sample callback only runs from the overlay's 4 Hz interval, after construction.
        this.debugOverlay = DebugOverlay.create(app, debugSetup, {
            sample: () => sampleWorldDebug({
                overlay: this.debugOverlay!, stage: this.stage, lightPipeline: this.lightRenderPipeline, lidar: this.lidarManager,
                echoPings: this.edgeReveals.liveCount,
                walls: { culled: this.wallsCulled, total: this.cave.level?.wallChunkCount() ?? 0 },
                camera: this.cameraManager, particles: this.levelServices.particles,
                tutorial: this.flow.tutorialProgress(), depth: this.getDepth(), seed: this.cave.level?.getSeed() ?? '',
                player: this.cave.player,
                caveLine: caveDebugLine(this.cave.summary, this.flow.tutorialProgress(), this.cave.nextDepth()),
                skinName: SkinManager.instance.getActiveSkin().name,
                masked: this.modeSettings.masked,
                audioLine: this.levelServices.audio.getDebugLine(),
                stalkerStrategy: this.debug.stalkerAlwaysKnows ? 'alwaysKnows' : 'senses',
                stalkers: this.cave.level?.stalkerStates() ?? [],
                motes: this.cave.level?.moteCounts() ?? null,
            }),
            onToggle: toggle => this.onOverlayToggle(toggle),
            ascend: () => this.cave.ascend(),
            stingPlayer: () => this.debugSting(),
            stalker: action => { this.cave.level?.debugStalker(action); },
            caveLink: () => {
                const cave = this.getCaveKey();
                return cave ? buildCaveLink(window.location.href, cave) : null;
            },
            modeSettings: this.modeSettings,
        });

        // Input lock flips (intro, exits, menu) drive the HUD
        this.flow.onInputLockChanged(locked => this.inputLockChanged.emit(locked));

        // Initialize input manager
        this.inputManager = new InputManager(app.canvas);

        // Every PIXI container, the lightmap texture/sprite and the window resize listener
        this.stage = new StageLayers(app, this.debugOverlay, this.debug);
        this.mapReveal = new MapRevealLayer(this.stage.mapRevealContainer);
        // Onboarding cues (#256). Under `?debug` the tips are never saved as seen, so every reload teaches again (style: `?debug&teach=`)
        this.coach = new Coach(
            this.debug.teachStyle, this.debug.enabled ? memorySeenStore() : this.onboarding.seenStore(), this.stage.worldContainer,
        );
        this.sentries = new SentryReward(this.flow, this.mapReveal, this.levelServices.audio);

        // Collision dispatcher: needs the entity containers, so it is built after StageLayers
        this.collisionDispatcher = new CollisionDispatcher({
            debug: this.debug,
            preEntitiesContainer: this.stage.preEntitiesContainer,
            postEntitiesContainer: this.stage.postEntitiesContainer,
            // Exit contact: counted once (repeat contacts and contacts mid-transition are refused by the flow);
            // the transition itself starts after world.step()
            onExitReached: () => {
                if (!this.flow.requestExit()) return false;
                if (this.flow.tutorialIndex === null) this.saveProgress.recordLevelCompleted();
                else if (this.flow.nextLevel().kind === 'depth') {
                    // The last tutorial room: a required first run is over (#256)
                    this.onboarding.markTutorialDone();
                    this.tutorialDoneThisSession = true;
                }
                this.levelServices.audio.playSfx('exit');
                return true;
            },
            onSentryCollected: () => this.sentries.onPickup(this.cave.level, this.cave.player),
            // A sting (a Stalker's touch): a micro-shake, but never while a transition is covering the cave
            onPlayerStung: this.sting.onPlayerStung,
            onTorchCollected: () => this.inputManager.rumble('torch'),
            flow: this.flow,
            onSentryHitWall: (x, y, ox, oy) => {
                if (this.cave.level && this.modeSettings.isOn('sentryEchoes')) this.edgeReveals.queue(x, y, ox, oy, this.cave.level.getLidarSurface());
            },
        });

        // LIDAR SFX plays only when a pulse actually starts (not on cooldown no-ops)
        this.lidarManager.onFired = () => {
            this.levelServices.audio.playSfx('lidar');
            this.inputManager.rumble('pulse');
            this.lidarFired.emit();
            this.pulsePrompt.retire();
        };
        // The pulse's front each frame: Stalkers hear it, take hits and die to it
        this.lidarManager.onPulseFront = (front) => this.cave.level?.onPulseFront(front);

        // Camera manager (moves the world container, keeps the lights container viewport-aligned)
        this.cameraManager = new CameraManager(this.stage.worldContainer, this.stage.lightsContainer, () => this.stage.viewport());

        // Light render pipeline (renders into the stage's lightmap texture)
        this.lightRenderPipeline = new LightRenderPipeline(
            this.app.renderer as PIXI.Renderer,
            this.stage.tempLightmapContainer,
            this.stage.lightmapTexture,
            this.stage.transparentBgRect,
            this.modeSettings,
        );
        // Masked play (the default; Full Sight turns it off): soft player-view mask on the entity layers
        this.maskingSystem = new MaskingSystem(
            this.stage.entityContainerGroup,
            this.stage.lightmapSprite,
            () => this.lightRenderPipeline.getMaskedPeak(),
        );
        this.maskingSystem.setEnabled(this.modeSettings.masked);
        let zoomsInWas = this.modeSettings.zoomsIn;
        let wanderWas = this.modeSettings.wander;
        this.modeSettings.onChange(({ sentryEchoes }) => {
            this.maskingSystem.setEnabled(this.modeSettings.masked);
            const wander = this.modeSettings.wander;
            if (wander !== wanderWas) {
                wanderWas = wander;
                this.cave.applyWander(wander);
            }
            const zoomsIn = this.modeSettings.zoomsIn;
            if (zoomsIn !== zoomsInWas) {
                // Switching Full Sight or Wander Mode previews it in the live cave: ease in to the masked start zoom, or back to the default
                zoomsInWas = zoomsIn;
                if (zoomsIn) this.cameraManager.zoomTo(Config.Hardcore.startZoom);
                else this.cameraManager.resetZoom();
            }
            if (!sentryEchoes) this.edgeReveals.reset(); // switching the mode off clears the live pings at once
        });

        // A resize recreates the lightmap texture, then snaps the camera back onto the player
        this.stage.onLightmapChanged(texture => this.lightRenderPipeline.setLightmapTexture(texture));
        this.stage.onResized(() => this.cameraManager.instantlyCenterCamera());

        // Create post-processing and apply the saved skin's filter look
        this.postFx = new PostFx(this.stage.worldContainer, this.debugOverlay);
        this.postFx.applySkin(SkinManager.instance.getActiveSkin());

        // Live skin changes (preview key, future cosmetics UI) restyle the player and filters in place
        SkinManager.instance.onSkinChanged(skin => this.applySkin(skin));

        this.transitions = new TransitionDirector({
            flow: this.flow,
            overlay,
            audio: this.levelServices.audio,
            currentDepth: () => this.cave.nextDepth(),
            caveDepth: () => this.getDepth(),
            swapLevel: () => {
                this.debugOverlay?.skipFrame();
                this.reset();
                // A new cave (or the same one rebuilt after a light-out) starts with full color
                this.lightDrain.level = 0;
                this.lightDrain.kick = 0;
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
     * Resulting teardown: session, light pipeline, camera, collisions, level,
     * stage containers, lights / map reveal / LIDAR / particles, physics.
     */
    /**
     * A sting landed (a Stalker's touch, or `?debug` Sting me): the shake (its one call site, guarded by
     * `architecture.test.ts`), the rumble and the color drain's kick (#255). Never while a transition covers the cave.
     */
    private readonly sting = {
        onPlayerStung: (): void => {
            if (!this.flow.acceptsGameplayEvents()) return;
            this.cameraManager.shake();
            this.inputManager.rumble('sting');
            stingLightDrain(this.lightDrain, Config.GameFeel.LightDrain);
        },
    };

    /**
     * `?debug` Sting me (#255 play-test): a sting as if a Stalker touched the orb from just ahead of it: the light cost,
     * the knockback, the pop, the SFX, the shake and the drain. Only while playing, never on a light that is out.
     */
    private debugSting(): void {
        const player = this.cave.player;
        if (!player?.body || player.isLightOut() || !this.flow.acceptsGameplayEvents()) return;
        const at = player.body.getPosition();
        const v = player.body.getLinearVelocity();
        const speed = Math.hypot(v.x, v.y);
        const ahead = speed > 0.1 ? { x: v.x / speed, y: v.y / speed } : { x: 1, y: 0 };
        this.levelServices.audio.playSfx('sting');
        player.onPickup(EntityType.Stalker);
        player.knockBackFrom(at.x + ahead.x, at.y + ahead.y);
        this.sting.onPlayerStung();
    }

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
                    this.mapReveal.clear(); // kills the map reveal's timeline
                    this.lidarManager.reset(); // keeps the shared glow Graphics
                    this.edgeReveals.reset(); // Sentry Echoes pings (keeps its Graphics)
                    ParticleEffectManager.instance.removeAllEffects(); // recycles pooled bursts
                },
            },
            stage: {
                attach: () => this.stage.attach(),
                detach: () => this.stage.detach(),
            },
            level: {
                attach: () => this.buildLevel(),
                detach: () => this.cave.destroy(), // every entity (player included); bodies are queued
            },
            collisions: bind(this.collisionDispatcher),
            camera: {
                attach: () => {
                    // Masked play: every cave starts zoomed in; in Full Sight and Wander Mode the zoom carries over between caves
                    if (this.modeSettings.zoomsIn) this.cameraManager.snapZoom(Config.Hardcore.startZoom);
                    this.cameraManager.attach(this.session()); // snaps the camera onto the new player
                },
                detach: () => this.cameraManager.detach(),
            },
            lightPipeline: bind(this.lightRenderPipeline),
            session: {
                attach: () => {
                    // The map reveal needs every Sentry that spawned (#136); tutorial rooms opt in per room
                    const room = this.cave.tutorialRoom();
                    this.sentries.beginCave(room ? room.revealsMap : true, this.cave.level!.getInitialSentryCount());
                },
                detach: () => this.sentries.endCave(),
            },
        };
        return new LevelLifecycle(LEVEL_STEP_ORDER.map(name => ({ name, ...hooks[name] })));
    }

    private session(): LevelSession<Level, Player> {
        return this.cave.session();
    }

    /** Builds the cave the flow points at (`CaveSession.build`), timed for the `?debug` level-build buckets. */
    private buildLevel() {
        this.debugOverlay?.beginBuild(); // the blueprint builders (via LevelFactory.markPhase) and Level add phase marks
        this.caveSerial++;
        this.cave.build({
            physicsWorld: this.world!,
            physicsManager: this.physicsManager!,
            containers: this.stage.levelContainers(),
            lidarManager: this.lidarManager,
            debug: this.debug,
        });
        this.debugOverlay?.endBuild();
    }

    private applySkin(skin: SkinPreset) {
        this.cave.player?.applySkin(skin);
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

    /**
     * True while Play must lead into the tutorial rooms (#256): a first-time player when `OnboardingConfig` requires
     * it (never under `?debug` or `?skip=tutorial`, so those links open their cave), or any player under
     * `?debug&firstrun`, until they finish the last room.
     */
    tutorialRequired(): boolean {
        return tutorialRequired({
            policy: Config.Onboarding.requireTutorialFirst && !this.debug.enabled && !this.visit.skipTutorial,
            forced: this.debug.firstRun,
            levelsCompleted: this.saveProgress.getLevelsCompleted(),
            tutorialDone: this.onboarding.tutorialDone,
            doneThisSession: this.tutorialDoneThisSession,
        });
    }

    /** Current tutorial room as { index (0-based), total }, or null in normal play. */
    getTutorialProgress(): { index: number; total: number } | null {
        return this.flow.tutorialProgress();
    }

    /** Swaps the (frozen, behind-the-intro) cave for tutorial Room 1. Saved progress is untouched. */
    startTutorial() {
        if (this.flow.startTutorial()) this.reset();
    }

    /** Leaves tutorial for a fresh procedural cave at the current depth. Saved progress is untouched. */
    leaveTutorial() {
        if (this.flow.leaveTutorial()) this.reset();
    }

    /** True while input is discarded (intro, level transition, or menu). */
    isInputLocked(): boolean {
        return this.flow.isInputLocked();
    }

    /** Subscribe to input lock/unlock (drives HUD visibility). Fires on every change. */
    onInputLockChanged(cb: (locked: boolean) => void): Unsubscribe {
        return this.inputLockChanged.on(cb);
    }

    /** The live procedural cave as a seed and depth (the `?debug` Cave link button, #145); null in tutorial rooms. */
    getCaveKey(): CaveKeyParams | null {
        const seed = this.cave.level?.getSeed();
        return this.flow.tutorialIndex === null && seed ? { seed, depth: this.getDepth() } : null;
    }

    /** Depth shown for the current cave (HUD, intro labels, `?debug`): `CaveSession.depth`. */
    getDepth(): number {
        return this.cave.depth();
    }

    /**
     * Level reset: detaches everything bound to the current level (reverse lifecycle order) and builds the
     * level the flow points at. The dev leak check samples in between, when nothing level-owned exists.
     */
    private reset() {
        this.clock.reset(); // the new cave starts with no backlog of steps
        this.debugOverlay?.beginReset();
        this.lifecycle.rebuild(() => this.leakCheck?.sampleReset());
        this.debugOverlay?.endReset();
    }

    /**
     * Called every frame. Steps physics, updates entities, and handles camera movement.
     * @param {number} deltaTime - Time since the last frame, in seconds.
     */
    update(deltaTime: number) {
        const perf = this.debugOverlay; // null in normal play: every `perf?.` below is a single null check
        perf?.beginFrame();

        // Poll gamepad first so edge-triggered button state is fresh for this frame
        this.inputManager.pollGamepad();
        if (this.inputManager.anyGamepadButtonJustPressed()) this.levelServices.audio.nudge();
        this.pollMenuInput();

        // Handle input, as this might affect the physics
        this.updateFromInput(deltaTime);
        perf?.lap(PerfStage.Input);

        // Fixed-step physics (T14): 0..maxSubSteps steps of exactly 1/60 s. Bodies queued for destruction are flushed
        // before every step (Planck forbids destroying them inside one) and on frames that run no step. While the
        // menu holds physics the clock is reset, so resuming never bursts.
        this.physicsManager?.update();
        const steps = this.flow.isPhysicsHeld() ? (this.clock.reset(), 0) : this.clock.advance(deltaTime);
        const step = this.clock.stepSeconds;
        for (let i = 0; i < steps; i++) {
            if (i > 0) this.physicsManager?.update();
            this.cave.level!.fixedUpdate(step); // records each body's start pose, then per-step logic (steering, kicks)
            this.world!.step(step);
            this.collisionDispatcher.recheckTouches(); // a pinned Stalker stings again after its retreat (BUG-9)
        }

        // Light as health: judged after the steps (the fade runs in them, hits land inside contacts), so an exit taken
        // anywhere in this frame wins (`CaveSession.checkLightOut`)
        this.cave.checkLightOut();

        // Exit / restart transition (must run after the physics steps): starts the cover on a fresh exit or light-out;
        // once covered it swaps the level (old one gone, so skip the rest of this frame)
        if (this.transitions.afterPhysicsStep()) return;
        perf?.lap(PerfStage.Physics);
        perf?.record(PerfStage.Steps, steps);
        perf?.record(PerfStage.Alpha, this.clock.alpha);

        // Update level visuals, interpolated between the last two steps
        // (For player, dynamic entities, static entities with effect, dynamic geometry, etc)
        this.cave.level!.update(deltaTime, this.clock.alpha);
        perf?.lap(PerfStage.Level);

        // Update particle effects, culled by last frame's camera view (#149; the margin covers one frame of scroll)
        const camOffset = this.cameraManager.getCameraOffset();
        const camScale = this.cameraManager.getScale();
        const view = this.particleView;
        view.x = camOffset.x;
        view.y = camOffset.y;
        view.width = this.app.screen.width / camScale;
        view.height = this.app.screen.height / camScale;
        ParticleEffectManager.instance.update(deltaTime, view);
        perf?.lap(PerfStage.Particles);

        // Update LIDAR
        this.lidarManager.update(deltaTime);
        this.edgeReveals.update(deltaTime);
        perf?.lap(PerfStage.LidarUpdate);

        // Update camera
        this.cameraManager.updateCamera(deltaTime);
        perf?.lap(PerfStage.Camera);

        // Wall chunks off this frame's view are not drawn (#151)
        {
            const offset = this.cameraManager.getCameraOffset();
            const scale = this.cameraManager.getScale();
            this.wallsCulled = this.cave.level!.cullWalls(offset.x, offset.y, this.app.screen.width / scale, this.app.screen.height / scale);
        }

        // Update and render the lights (the `?debug` Lights toggle can switch them off entirely to measure their cost)
        const viewport = this.stage.viewport();
        const cameraOffset = this.cameraManager.getCameraOffset();
        const scale = this.cameraManager.getScale();
        Light.exactShadows = !this.debug.lightFixedRays; // `?debug` Shadows A/B; dynamic lights follow at once, static ones next cave
        Player.weightyTurn = this.debug.weightyTurn; // `?debug` Turn A/B, read on every physics step
        if (!perf || perf.lightsOn) {
            this.lightRenderPipeline.updateAndRenderLights(cameraOffset, viewport.width, viewport.height, scale);
        } else if (this.modeSettings.masked) {
            // `?debug` Lights off: the masked entity filter must not read the last lit frame (it would stay put on screen)
            this.lightRenderPipeline.clearLightmap();
        }
        this.cave.level!.updateMotes(deltaTime, cameraOffset, scale, this.stage.lightmapTexture, this.modeSettings.masked);
        // Masked play: the entity filter only covers the player light's box (no-op in Full Sight)
        this.maskingSystem.clipToLight(this.cave.player?.light, cameraOffset, viewport.width, viewport.height, scale);
        perf?.lap(PerfStage.Lights);
        if (perf && perf.lightsOn) {
            // Already measured inside the pipeline: shown as sub-lines under "lights", not timed again
            perf.record(PerfStage.Raycast, this.lightRenderPipeline.getRaycastTime());
            perf.record(PerfStage.LightRender, this.lightRenderPipeline.getLightRenderTime());
        }

        // Render LIDAR (uses camera offset, same as lights)
        this.lidarManager.render(this.stage.lidarContainer);
        this.edgeReveals.render(this.stage.lidarContainer);
        perf?.lap(PerfStage.LidarRender);

        // Stalker presence (#143): the grain thickens as the nearest Stalker closes in (eased; none while the cave is
        // not in play, so it fades out under the menu and the transition cards)
        const presence = Config.GameFeel.StalkerPresence;
        const distance = this.flow.acceptsGameplayEvents() ? this.cave.level!.nearestStalkerDistance() : Infinity;
        this.stalkerPresence = easePresence(this.stalkerPresence, presenceTarget(distance, presence), deltaTime, presence);
        this.postFx.setNoiseBoost(this.stalkerPresence < 1e-3 ? 0 : this.stalkerPresence * presence.maxExtraNoise);

        // Critical light (#255): the picture drains of color as the player's light nears out (also under the light-out
        // card, which it reaches fully drained; the swap resets it)
        const player = this.cave.player;
        if (player) {
            const drain = stepLightDrain(
                this.lightDrain, deltaTime, player.lightHealth(), Config.Player.lightOutRadius, Config.GameFeel.LightDrain,
                this.lightDrainFrame,
            );
            this.postFx.setDrain(drain.saturation, drain.darken);
        }

        // Onboarding cues (#256): tags on things first seen, a line at key moments, the guided room notes
        const cv = this.coachView;
        cv.playing = this.flow.acceptsGameplayEvents();
        cv.caveSerial = this.caveSerial;
        cv.level = this.cave.level;
        cv.player = player;
        cv.tutorialIndex = this.flow.tutorialIndex;
        cv.fading = this.cave.fades();
        cv.sentriesCollected = this.flow.sentriesCollectedCount;
        cv.sentryTarget = this.flow.sentryTargetCount;
        this.coach.update(deltaTime, cv);
        this.pulsePrompt.update(
            deltaTime, cv.playing, this.inputManager.inputDevice(), this.inputManager.padFamily(), this.controlSettings.isOn('padThrust'),
        );

        // Re-seed the CRT noise every frame
        this.postFx.reseedNoise();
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
        if (!this.cave.player || !this.cave.player.sprite) return;
        // Steering lasts one input frame: handleInput re-sets it, and a locked or pausing frame leaves it cleared
        this.cave.player.clearSteering();

        const levelPosition = { x: this.stage.worldContainer.x, y: this.stage.worldContainer.y };
        const scale = this.cameraManager.getScale();
        // The sprite is center-anchored at the drawn (interpolated) body center: the ball the player sees
        const playerScreenPos = worldToScreenPx(this.cave.player.sprite, scale, levelPosition);

        const actions = this.inputManager.getActions({
            padThrust: this.controlSettings.isOn('padThrust'),
            mouseFollow: this.controlSettings.isOn('mouseFollow') || this.debug.mouseHoverSteer,
            mouseNoSnap: this.debug.mouseNoSnap,
        });

        // Global controls work even while a transition is running
        if (actions.toggleMute) {
            this.levelServices.audio.toggleMute();
        }

        // Discard all other input during transitions (and drain edge flags so nothing buffers). Space / Esc / gamepad
        // A, Y, RB or Start (either pad scheme) may cut a card's hold short (TransitionDirector ignores them outside a hold).
        if (this.flow.isInputLocked()) {
            if (actions.skipCard) this.transitions.skipHold();
            this.inputManager.update();
            return;
        }

        // Esc / Start: the owner opens the pause menu (same path as the HUD Title button). Nothing else acts this frame.
        if (actions.pause) {
            this.pauseRequested.emit();
            this.inputManager.update();
            return;
        }

        // Zoom (ignored during the intro and transitions by the guard above)
        if (actions.zoomReset) this.cameraManager.resetZoom();
        this.cameraManager.applyZoomInput(actions.zoomImpulse + actions.zoomRate * Config.Camera.Zoom.keyRatePerSecond * deltaTime);

        this.cave.player.handleInput(actions, { levelPosition, playerScreenPos, scale });

        // Reset flags
        this.inputManager.update();
    }

    /**
     * A `?debug` overlay toggle changed: re-apply just that part of the game (immediately, never debounced).
     * The flags themselves persist across level swaps: a new `Level` and the stage re-read them on every build.
     */
    private onOverlayToggle(toggle: OverlayToggle) {
        if (!this.debugOverlay) return;
        if (toggle === 'filters') this.postFx.applySkin(SkinManager.instance.getActiveSkin());
        else if (toggle === 'geometry') this.cave.level?.applyDebugGeometryVisibility(); // wall rim / wireframe
        else this.stage.applyOverlayToggle(toggle); // lights / layers / map reveal
    }
}
