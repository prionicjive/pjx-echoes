// Game.ts
// Main game controller for pjx-echoes.
// Handles initialization, the main loop, and delegation to the World.
// Everything flows through here!

import gsap from 'gsap';
import { PixiPlugin } from "gsap/PixiPlugin";
import * as PIXI from 'pixi.js';
import { patchParticleFilterOffset } from './PixiPatches';
import { Config } from '../config/Config.ts';
import { World } from './World.ts';
import { TransitionOverlay } from './TransitionOverlay.ts';
import { IntroOverlay } from './IntroOverlay.ts';
import { HudOverlay } from './HudOverlay.ts';
import { SkinManager } from './SkinManager.ts';
import { PracticeHint } from './PracticeHint.ts';
import { SoundPrompt } from './SoundPrompt.ts';
import { AudioManager } from '../audio/AudioManager.ts';

export class Game {
    private app: PIXI.Application | null = null;
    private world: World | null = null;
    private overlay: TransitionOverlay | null = null;
    private intro: IntroOverlay | null = null;
    private hud: HudOverlay | null = null;
    private hint: PracticeHint | null = null;
    private soundPrompt: SoundPrompt | null = null;
    /** Gameplay input is unlocked (mirrors `World.onInputLockChanged`). */
    private playing = false;

    constructor() {}

    /**
     * Initializes the PIXI application, loads all required assets,
     * and starts the main game loop.
     * @async
     * @returns {Promise<void>}
     */
    async init() {
        // Local PIXI fixes (before any render); see PixiPatches
        patchParticleFilterOffset();

        // Set up PIXI application
        this.app = new PIXI.Application();
        await this.app.init({ 
            width: window.innerWidth, 
            height: window.innerHeight, 
            backgroundColor: 0x000000
        });
        document.body.appendChild(this.app.canvas);

        // Opaque black cover immediately; its text stays hidden until fonts are loaded
        this.overlay = new TransitionOverlay();

        // Register the GSAP Pixi plugin
        gsap.registerPlugin(PixiPlugin);

        // Give the plugin a reference to the PIXI object
        PixiPlugin.registerPIXI(PIXI);

        // Preload textures before starting the game loop to avoid rendering glitches.
        // TODO Load any other assets possibly need by the game
        await this.loadAssets();

        // Start loading SFX and arm the first-gesture audio unlock (never blocks or throws)
        AudioManager.instance.init();

        // Create the game world (its StageLayers owns the window resize). It builds the opening cave but stays locked (input discarded,
        // physics held) until the intro's Play button calls world.startPlay().
        this.world = new World(this.app, this.overlay);

        // Start the main loop so the cave renders behind the intro
        this.app.ticker.add((ticker) => this.update(ticker.deltaMS));

        // Intro / skin picker over a dim scrim. The opaque black cover fades out beneath it.
        this.intro = new IntroOverlay(
            this.world.getDepth(),
            () => this.handlePlay(),
            {
                secondary: { label: Config.Intro.practiceLabel, onSelect: () => this.handlePractice() },
                modeSettings: this.world.modeSettings,
            }
        );
        void this.overlay.hide(Config.Intro.underlayFadeDuration);
        void this.intro.reveal();

        // In-game HUD: starts hidden; shown only while input is unlocked (so never over the
        // intro or a level transition). The depth is refreshed while it is hidden.
        this.hud = new HudOverlay(this.hudLabel(), () => this.openTitle());
        this.hint = new PracticeHint();
        this.soundPrompt = new SoundPrompt();
        this.world.onInputLockChanged(locked => {
            this.playing = !locked;
            if (!locked) {
                this.hud?.setLabel(this.hudLabel());
                this.updateHint();
            } else {
                this.hint?.hide();
            }
            this.hud?.setVisible(!locked);
        });
        // Esc / gamepad Start during play opens the pause menu (same path as the HUD Title button); a gamepad drives
        // the intro / pause menu through the world's menu intents (keyboard goes through the overlay's own listener)
        this.world.onPauseRequested(() => this.openTitle());
        this.world.onMenuIntent(intent => this.intro?.handleIntent(intent));
        // The first real LIDAR pulse retires the Room 1 hint for good
        this.world.onLidarFired(() => this.hint?.retire());
        // Sentry pips: reset on every new cave, fill on pickups (initial state pulled once here)
        const sentries = this.world.getSentryProgress();
        this.hud.setSentryProgress(sentries.collected, sentries.target);
        this.world.onSentryProgress(({ collected, target }) => this.hud?.setSentryProgress(collected, target));
    }

    /** "PRACTICE n / 3" while in practice, otherwise "DEPTH N". */
    private hudLabel(): string {
        const practice = this.world?.getPracticeProgress();
        return practice
            ? `${Config.Hud.practiceLabel} ${practice.index + 1} / ${practice.total}`
            : `${Config.Hud.depthLabel} ${this.world?.getDepth() ?? SkinManager.instance.getLevelsCompleted() + 1}`;
    }

    /** Room 1 shows the LIDAR hint; leaving Room 1 (or normal play) retires it without a pulse. */
    private updateHint() {
        if (this.world?.getPracticeProgress()?.index === 0) this.hint?.show();
        else this.hint?.retire();
    }

    /**
     * HUD Title/Skins button, Esc or gamepad Start: re-opens the intro over the current (frozen) cave. Input is locked and
     * physics held by the world, the music fades out, and Play resumes the SAME cave via handlePlay().
     */
    private openTitle() {
        if (this.intro || !this.world?.pauseForMenu()) return;
        AudioManager.instance.suspendMusic();
        const practice = this.world.getPracticeProgress();
        this.intro = new IntroOverlay(
            this.world.getDepth(),
            () => this.handlePlay(),
            practice
                ? {
                    resume: true,
                    playLabel: `${Config.Intro.resumePracticeLabel} ${practice.index + 1} / ${practice.total}`,
                    secondary: { label: Config.Intro.skipPracticeLabel, onSelect: () => this.handleSkipPractice() },
                    modeSettings: this.world.modeSettings,
                }
                : { resume: true, modeSettings: this.world.modeSettings }
        );
        void this.intro.reveal();
    }

    /**
     * Play pressed. Runs synchronously inside the user gesture: audio is unlocked by the
     * AudioManager's own gesture listener, and the music starts here (never on the intro itself).
     * The intro then fades onto the already-built cave and gameplay input unlocks.
     */
    private handlePlay() {
        this.finishIntro();
    }

    /** Practice pressed (boot): swaps the cave behind the scrim for Room 1, then starts like Play. */
    private handlePractice() {
        this.world?.startPractice();
        this.finishIntro();
    }

    /** "Skip practice" (re-opened mid-practice): swaps to a procedural cave at the current depth. */
    private handleSkipPractice() {
        this.world?.leavePractice();
        this.finishIntro();
    }

    /** Shared tail of Play / Practice / Skip: music on (inside the gesture), fade onto the cave, unlock. */
    private finishIntro() {
        AudioManager.instance.enableMusic(Config.Audio.music.introFadeInSeconds);
        void this.intro?.dismiss().then(() => {
            this.intro = null;
            this.world?.startPlay();
        });
    }

    /**
     * Loads all texture assets needed for the game before gameplay begins.
     * @async
     * @returns {Promise<void>}
     */
    async loadAssets() {
        // Load spritesheet and related textures
        await PIXI.Assets.load(Config.Spritesheet.path);

        // Load fonts
        PIXI.Assets.addBundle("fonts", [
            {
                alias: "Jersey10",
                src: "/assets/fonts/Jersey10.ttf"
            }, {
                alias: "UbuntuMono",
                src: "/assets/fonts/UbuntuMono.ttf"
            }
        ]);
        await PIXI.Assets.loadBundle("fonts");
    }

    /**
     * Called every frame. Updates the game world
     * @param {number} deltaMS - Time since the last frame, in milliseconds.
     */
    update(deltaMS: number) {
        const deltaTime = deltaMS / 1000;

        if (!this.world) return;
        
        this.world.update(deltaTime);
        this.soundPrompt?.update(this.intro, this.playing);
    }
}
