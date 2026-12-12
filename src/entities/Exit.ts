import { LevelContext } from '../level/LevelContext';
import { StaticLight } from '../light/Light';
import { ParticleEffect } from '../particles/ParticleEffect';
import { EntityUtils } from '../utils/EntityUtils';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { EntityType } from './types';

export interface ExitOptions {
    spawnPoint: Point,
    containers: EntityContainers,
    levelContext: LevelContext,
    groupId: number
}

export class Exit extends BaseEntity {
    constructor(options: ExitOptions) {
        const preset = EntitiesConfig.Exit;
        const center = Exit.centerOf(options.spawnPoint, preset);
        const sprite = Exit.buildSprite(preset, options.spawnPoint);
        const body = Exit.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        // Light and effect are optional in exit.json
        const light = preset.light
            ? new StaticLight(center, options.levelContext.getLightCollision(), { ...preset.light })
            : undefined;
        const particleEffect = preset.particleEffect ? new ParticleEffect({ ...preset.particleEffect }) : undefined;

        super({
            services: options.levelContext.services,
            type: EntityType.Exit,
            sprite,
            body,
            light,
            particleEffect,
            containers: options.containers,
            groupId: options.groupId
        });

        // Set the initial position of the particle effect, then play it
        EntityUtils.syncEffectToSprite(this);
        this.particleEffect?.play();
    }

}