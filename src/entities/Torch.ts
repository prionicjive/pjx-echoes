import { LevelContext } from '../level/LevelContext';
import { StaticLight } from '../light/Light';
import { ParticleEffect } from '../particles/ParticleEffect';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { EntityType } from './types';
import { EntityUtils } from '../utils/EntityUtils';

export interface TorchOptions { 
    levelContext: LevelContext, 
    spawnPoint: Point,
    containers: EntityContainers
}

export class Torch extends BaseEntity {
    constructor(options: TorchOptions) {
        const preset = EntitiesConfig.Torch;
        const center = Torch.centerOf(options.spawnPoint, preset);
        const sprite = Torch.buildSprite(preset, options.spawnPoint);
        const body = Torch.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        // Light and effect are optional in torch.json
        const light = preset.light
            ? new StaticLight(center, options.levelContext.getLightCollision(), { ...preset.light })
            : undefined;
        const particleEffect = preset.particleEffect ? new ParticleEffect({ ...preset.particleEffect }) : undefined;

        super({
            services: options.levelContext.services,
            type: EntityType.Torch,
            sprite,
            body,
            light,
            particleEffect,
            containers: options.containers,
        });

        // Set the initial position of the particle effect, then play it
        EntityUtils.syncEffectToSprite(this);
        this.particleEffect?.play();
    }
}