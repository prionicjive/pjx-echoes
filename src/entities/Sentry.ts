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
import { EntityPreset } from '../config/EntitiesConfig';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import { DEFAULT_SENTRY_LOOK, SentryLook, SentryLookName, SentryLooks } from '../config/SentryLooksConfig';

export interface SentryOptions { 
    spawnPoint: Point,
    containers: EntityContainers, 
    initialVelocity?: planck.Vec2,
    levelContext: LevelContext,
    /** Which `SentryLooks` entry (#187); the default look when left out. */
    look?: SentryLookName,
}

export class Sentry extends BaseEntity {
    /** The look's spin cap (rad/s): bounces may add spin, but never past this. */
    private readonly maxSpin: number;

    constructor(options: SentryOptions) {
        const look: SentryLook = SentryLooks[options.look ?? DEFAULT_SENTRY_LOOK];
        const preset: EntityPreset = {
            ...EntitiesConfig.Sentry,
            sprite: { texture: look.texture, widthInMeters: look.size, heightInMeters: look.size, color: look.tint },
        };
        const center = Sentry.centerOf(options.spawnPoint, preset);
        const sprite = Sentry.buildSprite(preset, options.spawnPoint);
        const body = Sentry.buildLookBody(look, center, options.levelContext.getPhysicsWorld());

        const light = new DynamicLight(
            {...body.getPosition()},
            options.levelContext.getLightCollision(),
            { ...look.light },
        );

        // Create the particle effect and set initial position
        const particleEffect = new ParticleEffect(ParticleEffectsConfig[look.particleEffect]);

        super({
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
        this.maxSpin = look.spin * 3;
        if (look.spin > 0) this.body!.setAngularVelocity((Math.random() < 0.5 ? -1 : 1) * look.spin * (0.4 + 0.6 * Math.random()));
    }

    /**
     * The look's body: one fixture per convex piece, all with the Sentry preset's fixture settings (category, mask,
     * elastic bounce), so contacts route exactly as for the old circle. Starts at a random angle.
     */
    private static buildLookBody(look: SentryLook, center: { x: number, y: number }, world: planck.World): planck.Body {
        const preset = EntitiesConfig.Sentry.body!;
        const body = world.createBody({
            type: 'dynamic',
            position: new planck.Vec2(center.x, center.y),
            angle: look.spin > 0 ? Math.random() * Math.PI * 2 : 0,
            linearDamping: preset.linearDamping ?? 0,
        });
        for (const f of look.fixtures) {
            const shape = f.shape === 'circle'
                ? new planck.Circle(f.radius)
                : new planck.Polygon(f.points.map(([x, y]) => new planck.Vec2(x, y)));
            body.createFixture(shape, preset.fixture);
        }
        return body;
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
