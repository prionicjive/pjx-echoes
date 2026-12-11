import * as planck from 'planck';
import { Config } from '../config/Config';
import { LevelContext } from '../level/LevelContext';
import { DynamicLight } from '../light/Light';
import { ParticleEffect } from '../particles/ParticleEffect';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { EntityType } from './types';
import { EntityUtils } from '../utils/EntityUtils';

export interface SentryOptions { 
    spawnPoint: Point,
    containers: EntityContainers, 
    initialVelocity?: planck.Vec2,
    levelContext: LevelContext
}

export class Sentry extends BaseEntity {
    constructor(options: SentryOptions) {
        const preset = EntitiesConfig.Sentry;
        const center = Sentry.centerOf(options.spawnPoint, preset);
        const sprite = Sentry.buildSprite(preset, options.spawnPoint);
        const body = Sentry.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        // Create the light
        const light = EntitiesConfig.Sentry.light ? new DynamicLight(
            {...body.getPosition()},
            options.levelContext.getLightCollision(),
            { ...EntitiesConfig.Sentry.light! },
        ) : undefined;

        // Create the particle effect and set initial position
        const particleEffect = new ParticleEffect({
            ...EntitiesConfig.Sentry.particleEffect!,
        });

        super({
            services: options.levelContext.services,
            type: EntityType.Sentry,
            sprite,
            body,
            light,
            particleEffect,
            containers: options.containers
        });

        // Set the initial position of the particle effect
        EntityUtils.syncEffectToSprite(this);

        // Play the effect
        this.particleEffect!.play();

        // Set an initial velocity if provided
        if( options.initialVelocity) {
            this.body!.setLinearVelocity(options.initialVelocity);
        }
    }

    /** Per physics step: keeps the Sentry bouncing (kicks it off any axis it has stopped moving along). */
    protected override fixedUpdate(_step: number) {
        // Check to see if the sentry is locked to a certain axis and if so, nudge it away
        const epsilon = 0.01;
        const kick = 1;

        if (Math.abs(this.body!.getLinearVelocity().x) < epsilon) {
            const sign = Math.random() < 0.5 ? -1 : 1;
            this.body!.setLinearVelocity(new planck.Vec2(
                sign * kick,
                this.body!.getLinearVelocity().y
            ));
        }
        if (Math.abs(this.body!.getLinearVelocity().y) < epsilon) {
            const sign = Math.random() < 0.5 ? -1 : 1;
            this.body!.setLinearVelocity(new planck.Vec2(
                this.body!.getLinearVelocity().x,
                sign * kick
            ));
        }
    }

    /** Every rendered frame: sprite, light and trail at the body's interpolated pose. */
    override update(_deltaTime: number, alpha: number) {
        const pose = this.renderPose(alpha);
        this.sprite.x = pose.x * Config.PixelsPerMeter;
        this.sprite.y = pose.y * Config.PixelsPerMeter;
        this.sprite.rotation = pose.angle;

        EntityUtils.syncLightTo(this, pose);
        EntityUtils.syncEffectToSprite(this);
    }
}
