import * as planck from 'planck';
import { Config } from '../config/Config';
import { LevelContext } from '../level/LevelContext';
import { DynamicLight } from '../light/Light';
import { ParticleEffect } from '../particles/ParticleEffect';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { SentryLooks } from '../config/SentryLooksConfig';
import { DEFAULT_SENTRY_LOOK, type SentryLookName } from '../config/SentryLookNames';
import { EntityType } from './types';
import { EntityUtils } from '../utils/EntityUtils';

export interface SentryOptions { 
    spawnPoint: Point,
    containers: EntityContainers, 
    initialVelocity?: planck.Vec2,
    levelContext: LevelContext,
    /** Which look (#187, `SentryLooksConfig`); sentry.json's when left out. */
    look?: SentryLookName,
}

/** Spin at spawn for a Sentry that may turn (rad/s, random sign and amount); bounces may add up to 3x this. */
const SPAWN_SPIN = 1.2;

export class Sentry extends BaseEntity {
    constructor(options: SentryOptions) {
        const preset = SentryLooks[options.look ?? DEFAULT_SENTRY_LOOK];
        const center = Sentry.centerOf(options.spawnPoint, preset);
        const sprite = Sentry.buildSprite(preset, options.spawnPoint);
        const body = Sentry.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        // Light and effect are optional in sentry.json
        const light = preset.light ? new DynamicLight(
            {...body.getPosition()},
            options.levelContext.getLightCollision(),
            { ...preset.light },
        ) : undefined;
        const particleEffect = preset.particleEffect ? new ParticleEffect({ ...preset.particleEffect }) : undefined;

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
        this.particleEffect?.play();

        // Set an initial velocity if provided
        if( options.initialVelocity) {
            this.body!.setLinearVelocity(options.initialVelocity);
        }

        // A shape that may turn starts turning, at a random angle (a circle turning shows nothing: it keeps still)
        const turns = !preset.body!.fixedRotation && preset.body!.shapes!.some(s => s.shape !== 'circle');
        this.maxSpin = turns ? SPAWN_SPIN * 3 : 0;
        if (turns) {
            this.body!.setAngle(Math.random() * Math.PI * 2);
            this.body!.setAngularVelocity((Math.random() < 0.5 ? -1 : 1) * SPAWN_SPIN * (0.4 + 0.6 * Math.random()));
        }
    }

    /** Bounces may add spin, but never past this (rad/s). */
    private readonly maxSpin: number;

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
        const spin = this.body!.getAngularVelocity();
        if (Math.abs(spin) > this.maxSpin) this.body!.setAngularVelocity(Math.sign(spin) * this.maxSpin);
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
