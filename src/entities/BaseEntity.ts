import * as PIXI from 'pixi.js';
import * as planck from 'planck';
import { Light } from '../light/Light';
import { ParticleEffect } from '../particles/ParticleEffect';
import type { LevelServices } from '../level/LevelContext';
import { EntityType, BodyType } from './types';
import { EntityUtils } from '../utils/EntityUtils';
import { PhysicsManager } from '../physics/PhysicsManager';
import { lerpPose, type Pose } from '../physics/FixedStep';
import { EntityPreset } from '../config/EntitiesConfig';
import { Config } from '../config/Config';
import { SpriteUtils } from '../utils/SpriteUtils';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import { Point } from '../utils/types';

export interface EntityContainers {
    containerForEntity: PIXI.Container;
    containerForParticleEffects?: PIXI.Container;
}

export interface BaseEntityOptions {
    type: EntityType;
    sprite: PIXI.Sprite;
    body?: planck.Body;
    light?: Light;
    particleEffect?: ParticleEffect;
    containers: EntityContainers;
    /** The level's managers (`LevelContext.services`): entities never reach for `X.instance` (guardrail in `architecture.test.ts`). */
    services: LevelServices;
    /** Exit group (exit, its gates and switch); written into the body's userData for contact routing. */
    groupId?: number;
}

export interface EntityUserData {
    type: BodyType;
    entity?: BaseEntity;
    body?: planck.Body;
    groupId?: number;
}

export abstract class BaseEntity {
    public id: string;
    public type: EntityType;
    public sprite: PIXI.Sprite;
    public body?: planck.Body;
    public light?: Light; // Can be DynamicLight or StaticLight
    public particleEffect?: ParticleEffect;
    public containers: EntityContainers;
    protected readonly services: LevelServices;
    /** Exit group this entity belongs to (Exit / Gate / Switch), undefined otherwise. */
    public readonly groupId?: number;

    /** Body pose at the start of the latest physics step: the "from" side of render interpolation. */
    private readonly prevPose: Pose = { x: 0, y: 0, angle: 0 };
    /** Body pose now (scratch, refreshed by `renderPose`). */
    private readonly currPose: Pose = { x: 0, y: 0, angle: 0 };
    /** Interpolated pose handed to the sprite / light / trail sync (reused every frame, never kept by callers). */
    private readonly drawPose: Pose = { x: 0, y: 0, angle: 0 };

    constructor(options: BaseEntityOptions) {
        this.type = options.type;
        this.groupId = options.groupId;
        this.id = EntityUtils.generateRandomId(this.type);
        this.sprite = options.sprite;
        this.containers = options.containers;
        this.services = options.services;

        // Add sprite to proper container
        options.containers.containerForEntity.addChild(this.sprite);

        // If provided, store body up
        if (options.body) {
            this.body = options.body;

            // Set user data with a self-referencing data
            this.body.setUserData({
                type: this.type,
                entity: this,
                body: this.body,
                groupId: options.groupId
            } as EntityUserData);
            // A new entity starts with no motion to blend, so it never lerps in from (0, 0)
            this.capturePose(this.prevPose);
        }

        // If provided, store and set light up for management
        if (options.light) {
            this.light = options.light;
            this.services.lights.addLight(this.light);
        }

        // If provided, store and set up particle effect for management
        if (options.particleEffect && this.containers.containerForParticleEffects) {
            this.particleEffect = options.particleEffect;
            this.containers.containerForParticleEffects.addChild(this.particleEffect.container);
            this.services.particles.addEffect(this.particleEffect);
        }
    }

    /**
     * Once per physics step, right before `world.step()`: records the pose the step starts from (for render
     * interpolation), then runs `fixedUpdate`. Called by `Level.fixedUpdate`.
     */
    beginStep(step: number): void {
        if (this.body) this.capturePose(this.prevPose);
        this.fixedUpdate(step);
    }

    /**
     * Per-step game logic that touches the body (forces, velocity kicks, AI), at the fixed physics rate
     * (`PhysicsConfig.Step`). Never draws: visuals belong in `update`.
     */
    protected fixedUpdate(_step: number): void {}

    /**
     * Once per rendered frame, after the physics steps: visuals only (sprite, light, trail). `alpha` is where the
     * frame sits between the previous and the latest step; moving entities draw at `renderPose(alpha)`.
     */
    update(_deltaTime: number, _alpha: number): void {}

    /**
     * The body's pose blended between the start and the end of the latest step (meters / radians). Returns a reused
     * object: read it straight away, never keep it. Without a body it is the origin.
     */
    protected renderPose(alpha: number): Pose {
        if (!this.body) return this.drawPose;
        return lerpPose(this.prevPose, this.capturePose(this.currPose), alpha, this.drawPose);
    }

    private capturePose(out: Pose): Pose {
        const p = this.body!.getPosition();
        out.x = p.x;
        out.y = p.y;
        out.angle = this.body!.getAngle();
        return out;
    }

    // ---------------------------------------------------------------------------
    // Construction helpers — call these from subclass constructors
    // ---------------------------------------------------------------------------

    /**
     * Builds a sprite from the preset dimensions/texture, with an optional color override. Center-anchored at the
     * entity's center (`centerOf`), like its body, light, halo and particles: moving entities sync it with
     * `pose * PPM`, and `sprite.x/y` is the center in world px (camera follow, pointer stop zone).
     */
    protected static buildSprite(preset: EntityPreset, spawnPoint: Point, colorOverride?: number): PIXI.Sprite {
        const center = BaseEntity.centerOf(spawnPoint, preset);
        return SpriteUtils.createSprite({
            texture: PIXI.Texture.from(preset.sprite.texture),
            x: center.x * Config.PixelsPerMeter,
            y: center.y * Config.PixelsPerMeter,
            anchor: { x: 0.5, y: 0.5 },
            width: preset.sprite.widthInMeters * Config.PixelsPerMeter,
            height: preset.sprite.heightInMeters * Config.PixelsPerMeter,
            color: colorOverride ?? preset.sprite.color
        });
    }

    /**
     * Returns the center of the entity tile in world-space meters.
     * For circular entities (Player, Sentry), widthInMeters === heightInMeters === radius * 2,
     * so widthInMeters / 2 is equivalent to radius.
     */
    protected static centerOf(spawnPoint: Point, preset: EntityPreset): Point {
        return {
            x: spawnPoint.x + preset.sprite.widthInMeters / 2,
            y: spawnPoint.y + preset.sprite.heightInMeters / 2
        };
    }

    /** Creates a physics body from the preset, placed at the given center position. */
    protected static buildBody(preset: EntityPreset, center: Point, physicsWorld: planck.World): planck.Body {
        return PhysicsUtils.createBody(physicsWorld, {
            ...preset.body!,
            position: new planck.Vec2(center.x, center.y)
        });
    }

    destroy(physicsManager: PhysicsManager) {
        this.destroyInternal(physicsManager, false);
    }

    gentlyDestroy(physicsManager: PhysicsManager) {
        this.destroyInternal(physicsManager, true);
    }

    /** True once destroy() / gentlyDestroy() has run. */
    public get destroyed(): boolean {
        return this._destroyed;
    }
    private _destroyed = false;

    /**
     * Idempotent: a repeat call (e.g. two contacts with the same pickup in one step) is a no-op, so the
     * light is never faded twice and the sprite is destroyed once.
     */
    private destroyInternal(physicsManager: PhysicsManager, gentle: boolean) {
        if (this._destroyed) return;
        this._destroyed = true;

        // Destroy (not just detach) the sprite: PIXI 8 keeps a per-sprite GPU cache entry until the sprite
        // fires 'destroyed'. The texture is a shared spritesheet frame, so it is kept.
        this.sprite.removeFromParent();
        this.sprite.destroy();

        if (this.body && this.body.getWorld()) {
            if (physicsManager) {
                physicsManager.destroyBody(this.body);
            } else {
                this.body.getWorld().destroyBody(this.body);
            }
        }

        if (this.light) {
            gentle
                ? this.services.lights.gentlyRemoveLight(this.light)
                : this.services.lights.removeLight(this.light);
        }

        if (this.particleEffect) {
            gentle
                ? this.services.particles.gentlyRemoveEffect(this.particleEffect)
                : this.services.particles.removeEffect(this.particleEffect);
        }
    }
}