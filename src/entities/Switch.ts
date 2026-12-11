import * as PIXI from 'pixi.js';
import { LevelContext } from '../level/LevelContext';
import { StaticLight } from '../light/Light';
import { ParticleEffect } from '../particles/ParticleEffect';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { EntityType } from './types';
import { EntityUtils } from '../utils/EntityUtils';
import { ColorUtils } from '../utils/ColorUtils';

export interface SwitchOptions {
    spawnPoint: Point,
    containers: EntityContainers,
    levelContext: LevelContext,
    color: number,
    groupId: number
}

export class Switch extends BaseEntity {
    constructor(options: SwitchOptions) {
        const baseColor = options.color;
        const darkenedColor = ColorUtils.darken(baseColor, 0.2);
        const lightenedColor = ColorUtils.lighten(baseColor, 0.2);
        const preset = EntitiesConfig.Switch;
        const center = Switch.centerOf(options.spawnPoint, preset);
        const sprite = Switch.buildSprite(preset, options.spawnPoint, baseColor);
        const body = Switch.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        // Light and effect are optional in switch.json; their colours follow the exit pair's colour
        const light = preset.light
            ? new StaticLight(center, options.levelContext.getLightCollision(), {
                ...preset.light,
                startColor: darkenedColor,
                endColor: baseColor
            })
            : undefined;
        const particleEffect = preset.particleEffect
            ? new ParticleEffect({
                ...preset.particleEffect,
                particleOptions: {
                    ...preset.particleEffect.particleOptions,
                    startTint: new PIXI.Color(baseColor),
                    endTint: new PIXI.Color(lightenedColor),
                }
            })
            : undefined;

        super({
            services: options.levelContext.services,
            type: EntityType.Switch,
            sprite,
            body,
            light,
            particleEffect,
            containers: options.containers,
            groupId: options.groupId
        });

        EntityUtils.syncEffectToSprite(this);

        // Play the effect
        this.particleEffect?.play();
    }

}