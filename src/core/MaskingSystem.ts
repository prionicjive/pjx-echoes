import * as PIXI from 'pixi.js';
import { Config } from '../config/Config.ts';
import { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import type { DebugFlags } from './DebugFlags.ts';
import type { LevelBound, LevelSession } from './LevelLifecycle.ts';

export class MaskingSystem implements LevelBound<Level, Player> {
    private player: Player | null = null;

    private maskUpdateTime: number = 0;

    private readonly playerViewMask: PIXI.Graphics;
    private readonly playerLightPolygonMask: PIXI.Graphics;
    private readonly entityContainerGroup: PIXI.Container;

    constructor(
        playerViewMask: PIXI.Graphics,
        playerLightPolygonMask: PIXI.Graphics,
        entityContainerGroup: PIXI.Container,
        private readonly debug: DebugFlags,
    ) {
        this.playerViewMask = playerViewMask;
        this.playerLightPolygonMask = playerLightPolygonMask;
        this.entityContainerGroup = entityContainerGroup;
    }

    attach({ player }: LevelSession<Level, Player>): void {
        this.player = player;
    }

    detach(): void {
        this.player = null;
    }

    getMaskUpdateTime(): number {
        return this.maskUpdateTime;
    }

    updatePlayerViewMask(): void {
        const start = performance.now();

        if (!this.validatePlayerViewMode()) {
            this.clearEntityMask();
            this.maskUpdateTime = performance.now() - start;
            return;
        }

        const polygon = this.player?.light?.getPolygon();
        if (!polygon || polygon.count < 3) {
            this.clearEntityMask();
            this.maskUpdateTime = performance.now() - start;
            return;
        }

        this.drawWorldSpaceMask(polygon.buffer, polygon.count);
        this.entityContainerGroup.mask = this.playerViewMask;

        this.maskUpdateTime = performance.now() - start;
    }

    clearEntityMask(): void {
        this.entityContainerGroup.mask = null;
    }

    clearAllMasks(): void {
        this.entityContainerGroup.mask = null;
        this.playerViewMask.clear();
        this.playerLightPolygonMask.clear();
    }

    private validatePlayerViewMode(): boolean {
        return this.debug.onlyDisplayInPlayerView && this.player?.light != null;
    }

    private drawWorldSpaceMask(buffer: Float32Array, count: number): void {
        const ppm = Config.PixelsPerMeter;

        this.playerViewMask.clear();
        this.playerViewMask.moveTo(buffer[0] * ppm, buffer[1] * ppm);
        for (let i = 1; i < count; i++) {
            this.playerViewMask.lineTo(buffer[i * 2] * ppm, buffer[i * 2 + 1] * ppm);
        }
        this.playerViewMask.closePath();
        this.playerViewMask.fill({ color: 0xffffff, alpha: 1 });
    }
}
