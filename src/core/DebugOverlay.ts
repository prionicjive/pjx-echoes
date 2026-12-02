import * as PIXI from 'pixi.js';
import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import { Level } from '../level/Level.ts';
import { InputManager } from '../input/InputManager.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';
import type { LightRenderPipeline } from './LightRenderPipeline.ts';
import type { MaskingSystem } from './MaskingSystem.ts';
import { SkinManager } from './SkinManager.ts';

export interface DebugOverlayOptions {
    debugText: PIXI.Text;
    inputManager: InputManager;
    /** Key 1: re-applies the lights layer visibility (`StageLayers.syncLightsVisibility`, which also respects `?perf` Lights). */
    syncLightsVisibility(): void;
    /** Its position is the camera offset shown in the text. */
    worldContainer: PIXI.Container;
    lightPipeline: LightRenderPipeline;
    /** Key 4 (player view mode) clears its masks when switched off. */
    masking: MaskingSystem;
    audio: AudioManager;
    /** One-line description of the active cave: depth, size, entity counts (needs the flow, so World supplies it). */
    caveLine(): string;
}

/** Debug keys (`, 1-5) and the PIXI debug text; reads its stats straight from the subsystems it is given. */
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
        const { inputManager, debugText, syncLightsVisibility, masking } = this.options;
        const keys = inputManager.getKeysState().keys;

        // Toggle debug text
        if (keys.get("`")?.justPressed) {
            Config.Debug.showDebugText = !Config.Debug.showDebugText;
            debugText.visible = Config.Debug.showDebugText;
        }

        // Toggle lights
        if (keys.get("1")?.justPressed) {
            Config.Debug.showLights = !Config.Debug.showLights;
            syncLightsVisibility();
        }

        // Toggle the wall rim outline
        if (keys.get("2")?.justPressed) {
            Config.Debug.showWallRim = !Config.Debug.showWallRim;
            this.level?.applyDebugGeometryVisibility();
        }

        // Toggle smooth contour wireframe (independent of the key 2 rim)
        if (keys.get("5")?.justPressed) {
            Config.Debug.showContourWireframe = !Config.Debug.showContourWireframe;
            this.level?.applyDebugGeometryVisibility();
        }

        // Toggle collision markers
        if (keys.get("3")?.justPressed) {
            Config.Debug.showCollisionMarkers = !Config.Debug.showCollisionMarkers;
        }

        // Toggle player view mode (entities only visible inside the player's light polygon)
        if (keys.get("4")?.justPressed) {
            Config.Debug.onlyDisplayInPlayerView = !Config.Debug.onlyDisplayInPlayerView;
            if (!Config.Debug.onlyDisplayInPlayerView) masking.clearAllMasks();
        }

    }

    updateDebugText(): void {
        const { debugText, worldContainer, lightPipeline, masking, audio, caveLine } = this.options;
        if (!debugText || !this.player || !this.level) return;

        const ls = lightPipeline.getLightUpdateStats();

        debugText.text =
            `FPS: ${Math.round(PIXI.Ticker.shared.FPS)}\n` +
            `Player (World): [${Math.floor(this.player.sprite.x)}, ${Math.floor(this.player.sprite.y)}]\n` +
            `Player (Current Tile): [${Math.floor(this.player.sprite.x / Config.PixelsPerMeter)}, ${Math.floor(this.player.sprite.y / Config.PixelsPerMeter)}]\n` +
            `Camera Offset: [${Math.floor(worldContainer.x)}, ${Math.floor(worldContainer.y)}]\n` +
            `${caveLine()}\n` +
            `Skin: ${SkinManager.instance.getActiveSkin().name} (K to cycle)\n` +
            `${audio.getDebugLine()}\n` +
            `Seed: ${this.level.getSeed()}\n` +
            `Raycast Time: ${lightPipeline.getRaycastTime().toFixed(2)}ms\n` +
            `Mask Update Time: ${masking.getMaskUpdateTime().toFixed(2)}ms\n` +
            `Light Render Time: ${lightPipeline.getLightRenderTime().toFixed(2)}ms\n` +
            `Lights: ${ls.activeLightCount} (culled ${ls.culledLightCount}) | Avg segs/light: ${ls.avgSegmentsPerLight.toFixed(1)} | Max: ${ls.maxSegmentsPerLight}\n` +
            `Ray×Seg tests/frame: ${ls.totalRaySegmentTests.toLocaleString()}`;
    }
}
