import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import type { PulseFront } from '../lidar/PulseFront';
import { ParticleEffect } from '../particles/ParticleEffect';
import type { LevelServices } from './LevelContext';

export interface MicroLifeOptions {
    services: LevelServices;
    /** The entity layer (masked in masked play, so the motes show in lit air there). */
    dustContainer: PIXI.Container;
    /** Read every frame: the `?debug` Dust button's A/B, motes carried by the orb and pushed by the LIDAR front. */
    dustDrifts(): boolean;
}

/**
 * A cave's dust (#154, JUICE-9), owned by its `Level`: one looping `DustMotes` effect around the player, in every mode
 * (owner play-test, 2026-12-11). With drift on, motes near the orb are carried along by it and the LIDAR front pushes
 * the motes it passes outward; off, they float where they were born and the orb moves through them.
 */
export class MicroLife {
    private readonly services: LevelServices;
    private readonly dust: ParticleEffect;
    private readonly dustDrifts: () => boolean;
    /** The player last frame (world px): its motion this frame is the wake. */
    private lastX = 0;
    private lastY = 0;
    private hasLast = false;
    /** This frame's LIDAR front (world px; radius < 0: none), set by `onPulseFront`, used by the next `update`. */
    private frontX = 0;
    private frontY = 0;
    private frontR = -1;

    constructor(options: MicroLifeOptions) {
        this.services = options.services;
        this.dustDrifts = options.dustDrifts;

        // One looping effect for the whole cave (one draw), registered so the manager steps it
        this.dust = new ParticleEffect(ParticleEffectsConfig.DustMotes);
        options.dustContainer.addChild(this.dust.container);
        this.services.particles.addEffect(this.dust);
    }

    /** Every frame, after the entities: the dust follows the player (world px) and, with drift on, moves its motes. */
    update(deltaTime: number, playerX: number, playerY: number): void {
        const dust = this.dust;
        dust.setPosition(playerX, playerY);
        if (!dust.isPlaying()) dust.play();
        if (this.hasLast && this.dustDrifts()) this.drift(deltaTime, playerX - this.lastX, playerY - this.lastY, playerX, playerY);
        this.lastX = playerX;
        this.lastY = playerY;
        this.hasLast = true;
        this.frontR = -1;
    }

    /** The LIDAR front this frame (meters); the next `update` pushes the motes it is passing. */
    onPulseFront(front: Readonly<PulseFront>): void {
        const ppm = Config.PixelsPerMeter;
        this.frontX = front.originX * ppm;
        this.frontY = front.originY * ppm;
        this.frontR = front.radius * ppm;
    }

    /** Moves the live motes (their views sit in world px): the orb's wake, then the pulse's push. Allocation-free. */
    private drift(dt: number, moveX: number, moveY: number, px: number, py: number): void {
        const D = Config.GameFeel.MicroLife.dust;
        const ppm = Config.PixelsPerMeter;
        const wake = D.wakeRadius * ppm;
        const band = D.pulseBand * ppm;
        const push = D.pulsePush * ppm * dt;
        const motes = this.dust.container.particleChildren;
        for (let i = 0; i < motes.length; i++) {
            const m = motes[i];
            const d = Math.hypot(m.x - px, m.y - py);
            if (d < wake) {
                const w = D.wakeShare * (1 - d / wake);
                m.x += moveX * w;
                m.y += moveY * w;
            }
            if (this.frontR >= 0) {
                const dx = m.x - this.frontX, dy = m.y - this.frontY;
                const r = Math.hypot(dx, dy);
                if (r > 1e-6 && r <= this.frontR && r > this.frontR - band) {
                    m.x += (dx / r) * push;
                    m.y += (dy / r) * push;
                }
            }
        }
    }

    destroy(): void {
        this.services.particles.removeEffect(this.dust);
    }
}
