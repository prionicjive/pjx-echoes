import { Config } from '../config/Config.ts';
import type { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import { buildPracticeBlueprint, buildProcGenBlueprint, withoutStalkers } from '../level/LevelBlueprint.ts';
import { LevelFactory, type LevelDeps } from '../level/LevelFactory.ts';
import type { LevelServices } from '../level/LevelContext.ts';
import type { ModeSettings } from '../storage/ModeSettings.ts';
import type { SaveProgress } from '../storage/SaveProgress.ts';
import { resolveProcGenForDepth, type DepthSummary } from '../utils/DepthScaling.ts';
import type { GameFlow } from './GameFlow.ts';
import type { LevelSession } from './LevelLifecycle.ts';
import type { MapRevealArea, MapRevealStyle } from '../lidar/MapRevealLayer.ts';
import type { ContourLoop } from '../utils/CaveContourUtils.ts';
import type { Point } from '../utils/types.ts';

type PracticeRoom = (typeof Config.Practice.rooms)[number];

/** What the session needs from World, read when a cave is built or an event arrives (never kept). */
export interface CaveSessionOptions {
    flow: GameFlow;
    modeSettings: ModeSettings;
    saveProgress: SaveProgress;
    services: LevelServices;
    /** Masked play's reward for the last Stalker (#123): the camera eases out to this zoom. */
    zoomOutTo(zoom: number): void;
    /** The last-Stalker clear's border reveal (World's second `MapRevealLayer`, once per cave), from `originPx`, within `area`. */
    revealMap(loops: readonly ContourLoop[], originPx: Point, style: MapRevealStyle, area: MapRevealArea): void;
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
    /** Depth the current procedural cave was built at (the `?debug&depth=` override or saved progress + 1); null in practice. */
    private caveDepth: number | null = null;
    /** Resolved depth-scaling summary of the current procedural cave (null in practice rooms), for the `?debug` overlay. */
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

    /** The practice room the flow points at, or null in normal play. */
    practiceRoom(): PracticeRoom | null {
        const index = this.options.flow.practiceIndex;
        return index === null ? null : Config.Practice.rooms[index];
    }

    /** Depth of the cave being entered (levels completed so far + 1). */
    nextDepth(): number {
        return this.options.saveProgress.nextDepth();
    }

    /**
     * Depth shown for the current cave (HUD, intro labels, `?debug`): the depth the procedural cave was built at, so a
     * `?debug&depth=` cave reads right; in practice, the depth the next procedural cave will have.
     */
    depth(): number {
        return this.caveDepth ?? this.nextDepth();
    }

    /** Builds the practice room or the depth-scaled procedural cave the flow points at. */
    build(deps: CaveBuildDeps): void {
        const { flow, modeSettings, saveProgress, services } = this.options;
        const levelDeps: LevelDeps = {
            ...deps,
            services,
            isGameplayActive: () => flow.acceptsGameplayEvents(),
            // Practice rooms are the tutorial and Wander Mode is pressure-free: no fade there (hits still count in practice)
            lightFadePerSecond: this.lightFadeRate(),
            onStalkersCleared: (x: number, y: number) => this.onStalkersCleared(x, y),
        };
        this._summary = null;
        this.caveDepth = null;
        let level: Level;
        if (this.practiceRoom()) {
            // Hand-crafted room: same Level pipeline, but never recorded as the last seed
            level = LevelFactory.create(buildPracticeBlueprint(flow.practiceIndex!, LevelFactory.markPhase), levelDeps);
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
    }

    /** Destroys every entity (player included): sprites, lights, effects; bodies are queued. */
    destroy(): void {
        this._level?.destroy();
        this._level = null;
        this._player = null;
    }

    /**
     * Wander Mode switched while a cave is live (the Modes drawer on the title or pause screen). On: the Stalkers
     * leave quietly and the fade stops. Off: the fade restarts; Stalkers come back from the next cave. Practice rooms
     * keep theirs (they teach them).
     */
    applyWander(wander: boolean): void {
        this._player?.setLightFade(this.lightFadeRate());
        if (wander && this._level && !this.practiceRoom()) this._level.removeStalkers();
    }

    /**
     * The player's light (their health) went out: ask the flow for a restart of this cave (same seed and depth; a
     * practice room is rebuilt from its index). Refused outside normal play, so an exit already taken wins; the light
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

    /** This cave's light fade: none in practice rooms (the tutorial) or in Wander Mode. */
    private lightFadeRate(): number {
        const fade = Config.Player.lightFade;
        if (this.practiceRoom()) return fade.practicePerSecond;
        return this.options.modeSettings.wander ? 0 : fade.perSecond;
    }

    /**
     * The last Stalker of the cave died (`LevelOptions.onStalkersCleared`). Masked play and Full Sight reward it (#123): the borders
     * within `clearReveal.radius` of the player light up in the Sentry reward's style (#204: `MapRevealLayer`, in the
     * Stalker's red; a disc around the player, not the whole cave, owner play-test 2026-12-11), and in masked play the view
     * eases out to `clearZoom` (Full Sight already plays at the normal zoom).
     */
    private onStalkersCleared(_x: number, _y: number): void {
        const { flow, modeSettings, services } = this.options;
        if (!flow.acceptsGameplayEvents()) return;
        if (!this._level) return;
        const ppm = Config.PixelsPerMeter;
        const { x, y } = this._level.getPlayerPosition();
        this.options.revealMap(this._level.getContourLoops(), { x: x * ppm, y: y * ppm }, Config.Stalker.clearReveal, Config.Stalker.clearReveal);
        // Full Sight already plays at the normal zoom; the border reveal plays in both (owner, 2026-12-11)
        if (modeSettings.masked) this.options.zoomOutTo(Config.Hardcore.clearZoom);
        services.audio.playSfx('mapReveal');
    }
}
