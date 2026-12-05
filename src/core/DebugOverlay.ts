import * as PIXI from 'pixi.js';
import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import { Level } from '../level/Level.ts';
import { InputManager } from '../input/InputManager.ts';
import type { DebugToggles } from './DebugFlags.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';
import type { LightRenderPipeline } from './LightRenderPipeline.ts';
import type { ModeSettings } from '../storage/ModeSettings.ts';

export interface DebugOverlayOptions {
    debugText: PIXI.Text;
    inputManager: InputManager;
    toggles: DebugToggles;
    /** Key 1: re-applies the lights layer visibility (`StageLayers.syncLightsVisibility`, which also respects `?perf` Lights) and refreshes the `?perf` buttons. */
    syncLightsVisibility(): void;
    /** Key 6: re-applies the map-reveal layer visibility (`StageLayers.syncMapRevealVisibility`). */
    syncMapRevealVisibility(): void;
    /** Its position is the camera offset shown in the text. */
    worldContainer: PIXI.Container;
    lightPipeline: LightRenderPipeline;
    /** Key 4 toggles the persisted Hardcore Mode (same `ModeSettings.set` path as the Modes drawer). */
    modeSettings: ModeSettings;
    audio: AudioManager;
    /** One-line description of the active cave: depth, size, entity counts (needs the flow, so World supplies it). */
    caveLine(): string;
    /** Name of the active skin. */
    skinName(): string;
}

/**
 * Debug keys (`, 1-6; key 4 toggles the real Hardcore setting) and the PIXI debug text; reads its stats straight from the subsystems it is given.
 * Only built under `?debug` (`World.debugOverlay` is null otherwise), and the only holder of `DebugToggles`.
 */
export class DebugOverlay implements LevelBound<Level, Player> {
    private player: Player | null = null;
    private level: Level | null = null;

    constructor(private readonly options: DebugOverlayOptions) {}

    attach({ level, player }: LevelSession<Level, Player>): void {
        this.level = level;
        this.player = player;
    }

    detach(): void {
        this.player = null;
        this.level = null;
    }

    handleDebugInput(): void {
        const { inputManager, debugText, toggles, syncLightsVisibility, syncMapRevealVisibility, modeSettings } = this.options;
        const keys = inputManager.getKeysState().keys;

        // Toggle debug text
        if (keys.get("`")?.justPressed) {
            debugText.visible = toggles.toggle('showDebugText');
        }

        // Toggle lights
        if (keys.get("1")?.justPressed) {
            toggles.toggle('showLights');
            syncLightsVisibility();
        }

        // Toggle the wall rim outline
        if (keys.get("2")?.justPressed) {
            toggles.toggle('showWallRim');
            this.level?.applyDebugGeometryVisibility();
        }

        // Toggle smooth contour wireframe (independent of the key 2 rim)
        if (keys.get("5")?.justPressed) {
            toggles.toggle('showContourWireframe');
            this.level?.applyDebugGeometryVisibility();
        }

        // Toggle collision markers
        if (keys.get("3")?.justPressed) {
            toggles.toggle('showCollisionMarkers');
        }

        // Toggle Hardcore Mode (persisted; entities and non-player light fade with the player light, LIDAR stays)
        if (keys.get("4")?.justPressed) {
            modeSettings.toggleHardcore();
        }

        // Toggle the Sentry map-reveal layer
        if (keys.get("6")?.justPressed) {
            toggles.toggle('showMapReveal');
            syncMapRevealVisibility();
        }
    }

    updateDebugText(): void {
        const { debugText, worldContainer, lightPipeline, modeSettings, audio, caveLine, skinName } = this.options;
        if (!debugText || !this.player || !this.level) return;

        const ls = lightPipeline.getLightUpdateStats();

        debugText.text =
            `FPS: ${Math.round(PIXI.Ticker.shared.FPS)}\n` +
            `Player (World): [${Math.floor(this.player.sprite.x)}, ${Math.floor(this.player.sprite.y)}]\n` +
            `Player (Current Tile): [${Math.floor(this.player.sprite.x / Config.PixelsPerMeter)}, ${Math.floor(this.player.sprite.y / Config.PixelsPerMeter)}]\n` +
            `Camera Offset: [${Math.floor(worldContainer.x)}, ${Math.floor(worldContainer.y)}]\n` +
            `${caveLine()}\n` +
            `Skin: ${skinName()} (K to cycle)\n` +
            `Hardcore: ${modeSettings.hardcore ? 'on' : 'off'} (4)\n` +
            `${audio.getDebugLine()}\n` +
            `Seed: ${this.level.getSeed()}\n` +
            `Raycast Time: ${lightPipeline.getRaycastTime().toFixed(2)}ms\n` +
            `Light Render Time: ${lightPipeline.getLightRenderTime().toFixed(2)}ms\n` +
            `Lights: ${ls.activeLightCount} (culled ${ls.culledLightCount}) | Avg segs/light: ${ls.avgSegmentsPerLight.toFixed(1)} | Max: ${ls.maxSegmentsPerLight}\n` +
            `Ray×Seg tests/frame: ${ls.totalRaySegmentTests.toLocaleString()}`;
    }
}
