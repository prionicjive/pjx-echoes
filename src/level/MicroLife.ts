import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { LidarConfig } from '../config/LidarConfig';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import type { PulseFront } from '../lidar/PulseFront';
import { sampleLidarGradient } from '../lidar/LidarScan';
import { ParticleEffect } from '../particles/ParticleEffect';
import type { ContourLoop } from '../utils/CaveContourUtils';
import { ColorUtils } from '../utils/ColorUtils';
import { GlintSweep, outcropCorners } from './ContourGlints';
import type { LevelServices } from './LevelContext';

export interface MicroLifeOptions {
    services: LevelServices;
    /** The masked entity layer (dust) and the unmasked LIDAR layer (glints). */
    dustContainer: PIXI.Container;
    glintContainer: PIXI.Container;
    loops: readonly ContourLoop[];
    /** True when rock lies within `maxT` meters along the unit ray from (ox, oy). */
    blocked(ox: number, oy: number, dx: number, dy: number, maxT: number): boolean;
    /** Read every frame: dust only drifts in masked play, where the light mask keeps it to lit air. */
    showDust(): boolean;
}

/**
 * A cave's small signs of life (#154), owned by its `Level`: dust motes drifting in the player's light (JUICE-9,
 * `DustMotes`) and glints dripping off rock corners a LIDAR pulse reaches (JUICE-10, `ContourGlint`).
 */
export class MicroLife {
    private readonly services: LevelServices;
    private readonly dust: ParticleEffect;
    private readonly showDust: () => boolean;
    private readonly glintContainer: PIXI.Container;
    private readonly blocked: MicroLifeOptions['blocked'];
    private readonly corners: Float64Array;
    private readonly sweep: GlintSweep;
    private glintPulse = -1;
    private glintsThisPulse = 0;
    /** Scratch for `GlintSweep.reached` (no allocation per frame). */
    private readonly reachedScratch: number[] = [];
    private readonly distScratch: number[] = [];

    constructor(options: MicroLifeOptions) {
        this.services = options.services;
        this.showDust = options.showDust;
        this.glintContainer = options.glintContainer;
        this.blocked = options.blocked;

        // One looping effect for the whole cave (one draw), registered so the manager steps it
        this.dust = new ParticleEffect(ParticleEffectsConfig.DustMotes);
        options.dustContainer.addChild(this.dust.container);
        this.services.particles.addEffect(this.dust);

        const G = Config.GameFeel.MicroLife.glint;
        this.corners = outcropCorners(options.loops, G.spacing, G.offset);
        this.sweep = new GlintSweep(this.corners, LidarConfig.maxRadius);
    }

    /** Every frame: the dust follows the player (world px), and starts or stops with masked play. */
    update(playerX: number, playerY: number): void {
        const dust = this.dust;
        dust.setPosition(playerX, playerY);
        const on = this.showDust();
        if (on === dust.isPlaying()) return;
        if (on) dust.play();
        else dust.stop();
    }

    /**
     * The LIDAR front this frame: each rock corner it has just reached in plain sight of the pulse's origin glints in
     * the pulse's colour at that depth, up to `glint.maxPerPulse` per pulse (nearest first).
     */
    onPulseFront(front: Readonly<PulseFront>): void {
        const G = Config.GameFeel.MicroLife.glint;
        if (front.id !== this.glintPulse) {
            this.glintPulse = front.id;
            this.glintsThisPulse = 0;
        }
        const reached = this.reachedScratch;
        const dist = this.distScratch;
        reached.length = 0;
        dist.length = 0;
        this.sweep.reached(front, reached, dist);
        const ppm = Config.PixelsPerMeter;
        for (let k = 0; k < reached.length && this.glintsThisPulse < G.maxPerPulse; k++) {
            const i = reached[k], d = dist[k];
            const x = this.corners[i], y = this.corners[i + 1];
            if (d > 1e-6 && this.blocked(front.originX, front.originY, (x - front.originX) / d, (y - front.originY) / d, d - 0.05)) continue;
            const tint = ColorUtils.lighten(sampleLidarGradient(d / LidarConfig.maxRadius), G.lighten);
            const fx = this.services.particles.playBurst(this.glintContainer, 'ContourGlint', { x: x * ppm, y: y * ppm }, tint);
            if (!fx) break; // pool full: no more this frame
            this.glintsThisPulse++;
        }
    }

    destroy(): void {
        this.services.particles.removeEffect(this.dust);
    }
}
