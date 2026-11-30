import * as PIXI from 'pixi.js';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import { Level } from '../level/Level.ts';
import { InputManager } from '../input/InputManager.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';

interface DebugStats {
    /** One-line description of the active cave: depth, size, entity counts */
    caveLine: string;
    skinName: string;
    audioLine: string;
    raycastTime: number;
    maskUpdateTime: number;
    lightRenderTime: number;
    activeLightCount: number;
    culledLightCount: number;
    avgSegmentsPerLight: number;
    maxSegmentsPerLight: number;
    totalRaySegmentTests: number;
}

export class DebugOverlay implements LevelBound<Level, Player> {
    private player: Player | null = null;
    private level: Level | null = null;

    private readonly debugText: PIXI.Text;
    private readonly inputManager: InputManager;
    private readonly lightsContainer: PIXI.Container;
    private readonly getWorldOffset: () => { x: number; y: number };
    private readonly getStats: () => DebugStats;
    private readonly onPlayerViewToggled: (enabled: boolean) => void;

    constructor(
        debugText: PIXI.Text,
        inputManager: InputManager,
        lightsContainer: PIXI.Container,
        getWorldOffset: () => { x: number; y: number },
        getStats: () => DebugStats,
        onPlayerViewToggled: (enabled: boolean) => void,
    ) {
        this.debugText = debugText;
        this.inputManager = inputManager;
        this.lightsContainer = lightsContainer;
        this.getWorldOffset = getWorldOffset;
        this.getStats = getStats;
        this.onPlayerViewToggled = onPlayerViewToggled;
    }

    attach({ level, player }: LevelSession<Level, Player>): void {
        this.level = level;
        this.player = player;
    }

    detach(): void {
        this.player = null;
        this.level = null;
    }

    handleDebugInput(): void {
        const keys = this.inputManager.getKeysState().keys;

        // Toggle debug text
        if (keys.get("`")?.justPressed) {
            Config.Debug.showDebugText = !Config.Debug.showDebugText;
            this.debugText.visible = Config.Debug.showDebugText;
        }

        // Toggle lights
        if (keys.get("1")?.justPressed) {
            Config.Debug.showLights = !Config.Debug.showLights;
            this.lightsContainer.visible = Config.Debug.showLights;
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
            this.onPlayerViewToggled(Config.Debug.onlyDisplayInPlayerView);
        }

    }

    updateDebugText(): void {
        if (!this.debugText || !this.player || !this.level) return;

        const offset = this.getWorldOffset();
        const stats = this.getStats();

        this.debugText.text =
            `FPS: ${Math.round(PIXI.Ticker.shared.FPS)}\n` +
            `Player (World): [${Math.floor(this.player.sprite.x)}, ${Math.floor(this.player.sprite.y)}]\n` +
            `Player (Current Tile): [${Math.floor(this.player.sprite.x / Config.PixelsPerMeter)}, ${Math.floor(this.player.sprite.y / Config.PixelsPerMeter)}]\n` +
            `Camera Offset: [${Math.floor(offset.x)}, ${Math.floor(offset.y)}]\n` +
            `${stats.caveLine}\n` +
            `Skin: ${stats.skinName} (K to cycle)\n` +
            `${stats.audioLine}\n` +
            `Seed: ${this.level.getSeed()}\n` +
            `Raycast Time: ${stats.raycastTime.toFixed(2)}ms\n` +
            `Mask Update Time: ${stats.maskUpdateTime.toFixed(2)}ms\n` +
            `Light Render Time: ${stats.lightRenderTime.toFixed(2)}ms\n` +
            `Lights: ${stats.activeLightCount} (culled ${stats.culledLightCount}) | Avg segs/light: ${stats.avgSegmentsPerLight.toFixed(1)} | Max: ${stats.maxSegmentsPerLight}\n` +
            `Ray×Seg tests/frame: ${stats.totalRaySegmentTests.toLocaleString()}`;
    }
}
