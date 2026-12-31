import { Config } from '../config/Config.ts';
import type { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import { buildTutorialBlueprint, buildProcGenBlueprint, withoutStalkers } from '../level/LevelBlueprint.ts';
import { LevelFactory, type LevelDeps } from '../level/LevelFactory.ts';
import type { LevelServices } from '../level/LevelContext.ts';
import type { ModeSettings } from '../storage/ModeSettings.ts';
import type { SaveProgress } from '../storage/SaveProgress.ts';
import { resolveProcGenForDepth, type DepthSummary } from '../utils/DepthScaling.ts';
import type { GameFlow } from './GameFlow.ts';
import type { LevelSession } from './LevelLifecycle.ts';

type TutorialRoom = (typeof Config.Tutorial.rooms)[number];

/** What the session needs from World, read when a cave is built or an event arrives (never kept). */
export interface CaveSessionOptions {
    flow: GameFlow;
    modeSettings: ModeSettings;
    saveProgress: SaveProgress;
    services: LevelServices;
    /** Masked play's reward for the last Stalker (#123): the camera eases out to this zoom. */
    zoomOutTo(zoom: number): void;
}

/** The live dependencies a cave is built with (World's physics world, stage containers, LIDAR, `?debug` flags). */
export type CaveBuildDeps = Omit<LevelDeps, 'services' | 'isGameplayActive' | 'lightFadePerSecond' | 'onStalkersCleared'>;

/**
 * The cave being played (ARCH-8, #155): its `Level` and `Player`, the depth it was built at and its depth-scaling
 * summary, plus the per-cave rules: which cave the flow points at (`build`), the light fade rate, Wander Mode
 * switched mid-cave, the last Stalker's reward and the light-out check. World keeps the loop and the lifecycle and
 * calls `build` / `destroy` from its `level` step.
 */
export class CaveSession {
    private _level: Level | null = null;
    private _player: Player | null = null;
    /** Depth the current procedural cave was built at (the `?debug&depth=` override or saved progress + 1); null in tutorial. */
    private caveDepth: number | null = null;
    /** Resolved depth-scaling summary of the current procedural cave (null in tutorial rooms), for the `?debug` overlay. */
    private _summary: DepthSummary | null = null;

    constructor(private readonly options: CaveSessionOptions) {}

    get level(): Level | null {
        return this._level;
    }

    /** The player of the current cave (built last, with the active skin); null between caves. */
    get player(): Player | null {
        return this._player;
    }

    get summary(): DepthSummary | null {
        return this._summary;
    }

    /** The lifecycle's level + player (valid once built). */
    session(): LevelSession<Level, Player> {
        return { level: this._level!, player: this._player! };
    }

    /** The tutorial room the flow points at, or null in normal play. */
    tutorialRoom(): TutorialRoom | null {
        const index = this.options.flow.tutorialIndex;
        return index === null ? null : Config.Tutorial.rooms[index];
    }

    /** Depth of the cave being entered: on from a cave link's depth this visit, else levels completed so far + 1. */
    nextDepth(): number {
        return this.options.flow.linkedNextDepth ?? this.options.saveProgress.nextDepth();
    }

    /**
     * Depth shown for the current cave (HUD, intro labels, `?debug`): the depth the procedural cave was built at, so a
     * `?debug&depth=` cave reads right; in tutorial, the depth the next procedural cave will have.
     */
    depth(): number {
        return this.caveDepth ?? this.nextDepth();
    }

    /** Builds the tutorial room or the depth-scaled procedural cave the flow points at. */
    build(deps: CaveBuildDeps): void {
        const { flow, modeSettings, saveProgress, services } = this.options;
        const levelDeps: LevelDeps = {
            ...deps,
            services,
            isGameplayActive: () => flow.acceptsGameplayEvents(),
            // Tutorial rooms are the tutorial and Wander Mode is pressure-free: no fade there (hits still count in tutorial)
            lightFadePerSecond: this.lightFadeRate(),
            onStalkersCleared: () => this.onStalkersCleared(),
        };
        this._summary = null;
        this.caveDepth = null;
        let level: Level;
        if (this.tutorialRoom()) {
            // Hand-crafted room: same Level pipeline, but never recorded as the last seed
            level = LevelFactory.create(buildTutorialBlueprint(flow.tutorialIndex!, LevelFactory.markPhase), levelDeps);
        } else {
            // A procedurally generated cave, scaled to the current depth (or the one-shot `?debug&depth=`)
            this.caveDepth = flow.takeDepthOverride() ?? this.nextDepth();
            const resolved = resolveProcGenForDepth(this.caveDepth);
            this._summary = resolved.summary;
            const blueprint = buildProcGenBlueprint(resolved.options, flow.takeSeedOverride() ?? undefined, LevelFactory.markPhase);
            // Wander Mode: the same cave (same seed, same draws), with its Stalkers left out
            level = LevelFactory.create(modeSettings.wander ? withoutStalkers(blueprint) : blueprint, levelDeps);
            saveProgress.setLastSeed(level.getSeed());
        }
        this._level = level;
        this._player = level.getPlayer();
        this._player.setDepth(this.caveDepth); // depth-band light tint (#143); tutorial rooms keep the plain colours
        const startLight = this.tutorialRoom()?.startLight;
        if (startLight !== undefined) this._player.startDim(startLight); // Room 1: light as health, shown (#256)
    }

    /** Destroys every entity (player included): sprites, lights, effects; bodies are queued. */
    destroy(): void {
        this._level?.destroy();
        this._level = null;
        this._player = null;
    }

    /**
     * Wander Mode switched while a cave is live (the Modes drawer on the title or pause screen). On: the Stalkers
     * leave quietly and the fade stops. Off: the fade restarts; Stalkers come back from the next cave. Tutorial rooms
     * keep theirs (they teach them).
     */
    applyWander(wander: boolean): void {
        this._player?.setLightFade(this.lightFadeRate());
        if (wander && this._level && !this.tutorialRoom()) this._level.removeStalkers();
    }

    /**
     * The player's light (their health) went out: ask the flow for a restart of this cave (same seed and depth; a
     * tutorial room is rebuilt from its index). Refused outside normal play, so an exit already taken wins; the light
     * stays out, so nothing is lost by a refused request. An accepted one snuffs what is left of the light (it goes out at
     * `Config.Player.lightOutRadius`, while it still reads), so the card follows the light looking gone (#160). Cheap
     * when the light is lit: one comparison per frame. World calls it after the physics steps.
     */
    checkLightOut(): void {
        const { flow, services } = this.options;
        if (!this._player?.isLightOut() || !flow.acceptsGameplayEvents() || !this._level) return;
        const cave = this.caveDepth === null ? null : { seed: this._level.getSeed(), depth: this.caveDepth };
        if (!flow.requestDeath(cave)) return;
        this._player.snuffLight();
        services.audio.playSfx('lightOut');
    }

    /** True when the light fades in this cave (the onboarding coach's fade line). */
    fades(): boolean {
        return this.lightFadeRate() > 0;
    }

    /** This cave's light fade: none in tutorial rooms (the tutorial; the last one fades, #256) or in Wander Mode. */
    private lightFadeRate(): number {
        const fade = Config.Player.lightFade;
        const room = this.tutorialRoom();
        if (room) return room.fades && !this.options.modeSettings.wander ? fade.perSecond : fade.tutorialPerSecond;
        return this.options.modeSettings.wander ? 0 : fade.perSecond;
    }

    /**
     * The last Stalker of the cave died (`LevelOptions.onStalkersCleared`), in any mode: the player ascends (#207, the
     * Ascendant look on `Player.ascend()`, cosmetic only, for the rest of this cave; it replaced #204's border reveal)
     * with the `mapReveal` chime, and in masked play the view eases out to `clearZoom` (Full Sight already plays at the
     * normal zoom).
     */
    private onStalkersCleared(): void {
        const { flow, modeSettings, services } = this.options;
        if (!flow.acceptsGameplayEvents() || !this._player) return;
        this.ascend();
        if (modeSettings.masked) this.options.zoomOutTo(Config.Hardcore.clearZoom);
        services.audio.playSfx('mapReveal');
    }

    /** The Ascendant look on the current player (also the `?debug` Ascend button, to preview it without a hunt). */
    ascend(): void {
        const player = this._player;
        if (!player || player.isAscended()) return;
        player.ascend();
        this._level?.startMoteWave('ascension', player.sprite.x / Config.PixelsPerMeter, player.sprite.y / Config.PixelsPerMeter);
    }
}
