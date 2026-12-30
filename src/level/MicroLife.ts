import * as PIXI from 'pixi.js';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import { ParticleEffect } from '../particles/ParticleEffect';
import type { LevelServices } from './LevelContext';

export interface MicroLifeOptions {
    services: LevelServices;
    /** The entity layer (masked in masked play, so the motes show in lit air there). */
    dustContainer: PIXI.Container;
}

/**
 * A cave's dust (#154, JUICE-9), owned by its `Level`: one looping `DustMotes` effect around the player, in every mode.
 * The motes float still where they were born and the orb moves through them (owner play-test, 2026-12-11: a drift
 * with the orb and the LIDAR front was tried and dropped).
 */
export class MicroLife {
    private readonly services: LevelServices;
    private readonly dust: ParticleEffect;

    constructor(options: MicroLifeOptions) {
        this.services = options.services;
        // One looping effect for the whole cave (one draw), registered so the manager steps it
        this.dust = new ParticleEffect(ParticleEffectsConfig.DustMotes);
        options.dustContainer.addChild(this.dust.container);
        this.services.particles.addEffect(this.dust);
    }

    /** Every frame, after the entities: the dust is emitted around the player (world px). */
    update(playerX: number, playerY: number): void {
        this.dust.setPosition(playerX, playerY);
        if (!this.dust.isPlaying()) this.dust.play();
    }

    /** Hidden while the `?debug` motes are on, so only one kind of dust is judged at a time. */
    set visible(visible: boolean) {
        this.dust.container.visible = visible;
    }

    destroy(): void {
        this.services.particles.removeEffect(this.dust);
    }
}
