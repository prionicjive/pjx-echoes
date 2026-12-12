import * as PIXI from 'pixi.js';
import * as planck from 'planck';
import type { NavPath } from '../ai/NavGrid';
import { createGlow, glowPhaseFor, stepGlow, type GlowState } from '../ai/StalkerGlow';
import { StalkerBrain, steerVelocity, type StalkerMode, type StalkerStrategyName, type StalkerView, type Steer } from '../ai/StalkerBrain';
import { Config } from '../config/Config';
import { DEFAULT_STALKER_LOOK, type StalkerLookName } from '../config/StalkerLookNames';
import { StalkerLooks } from '../config/StalkerLooksConfig';
import type { LevelContext } from '../level/LevelContext';
import { ParticleEffect } from '../particles/ParticleEffect';
import { DynamicLight } from '../light/Light';
import { EntityUtils } from '../utils/EntityUtils';
import { PulseFrontTracker, pulseReachesDisc, type PulseFront, type WallBlocks } from '../lidar/PulseFront';
import type { PhysicsManager } from '../physics/PhysicsManager';
import type { GridRayHit } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';
import { BaseEntity, type EntityContainers } from './BaseEntity';
import { EntityType } from './types';

export interface StalkerOptions {
    spawnPoint: Point;
    containers: EntityContainers;
    levelContext: LevelContext;
    nav: NavPath;
    /** The pursuit strategy to run, read every step (the `?debug` toggle swaps it live). */
    strategy(): StalkerStrategyName;
    /** The pursuit speed scale, read every step (the `?debug` Stalker speed A/B swaps it live). */
    speedScale(): number;
    /** Seeded random source for wandering (never `Math.random`: AI stays deterministic). */
    random: () => number;
    /** Which look (`StalkerLooksConfig`); stalker.json's when left out. */
    look?: StalkerLookName;
}

/** What one pulse front did to a Stalker. */
export type PulseOutcome = 'none' | 'hit' | 'killed';

/**
 * A dark hunter (no light of its own; only the neon Watcher and Maw looks carry a dim red one). The pure `StalkerBrain` decides where it wants to go once per physics step;
 * this class feeds it what it sees (a wall raycast to the player), steers the body and draws the sprite. LIDAR
 * pulses hurt it (`onPulseFront`, called by `Level` once per frame from `LidarManager`); touching the player stings
 * once (`sting`, from `CollisionDispatcher`). Nothing here reaches a manager singleton.
 */
export class Stalker extends BaseEntity {
    private readonly ctx: LevelContext;
    private readonly nav: NavPath;
    private readonly strategy: () => StalkerStrategyName;
    private readonly speedScale: () => number;
    private readonly brain: StalkerBrain;
    private readonly tracker = new PulseFrontTracker();
    private hp = Config.Stalker.hp;
    /** Unit knockback direction queued by a LIDAR hit, applied on the next physics step (0, 0 = none). */
    private knockX = 0;
    private knockY = 0;
    private tintedStunned = false;
    /** The look's sprite tint (restored after the stun flash). */
    private readonly tint: number;
    /** The ominous glow (#122): an additive halo under the body, breathing with its mode. Not a light. */
    private readonly halo: PIXI.Sprite;
    private readonly glow: GlowState;
    /** The halo's scale at its configured size (the breath swells it from here). */
    private readonly haloBaseScale: number;

    // Per-step scratch (allocation-free)
    private readonly view: StalkerView = { x: 0, y: 0, vx: 0, vy: 0, playerX: 0, playerY: 0, playerVisible: false };
    private readonly steer: Steer = { vx: 0, vy: 0 };
    private readonly origin: Point = { x: 0, y: 0 };
    private readonly dir: Point = { x: 0, y: 0 };
    private readonly rayHit: GridRayHit = { t: 0, index: 0 };
    private readonly velocity = new planck.Vec2(0, 0);
    /** `pulseReachesDisc`'s rock test over `raycastWalls`, bound once (no closure per pulse). */
    private readonly wallBlocks: WallBlocks = (ox, oy, dx, dy, maxT) => {
        this.origin.x = ox;
        this.origin.y = oy;
        this.dir.x = dx;
        this.dir.y = dy;
        return this.ctx.raycastWalls(this.origin, this.dir, maxT, this.rayHit) !== null;
    };

    constructor(options: StalkerOptions) {
        const preset = StalkerLooks[options.look ?? DEFAULT_STALKER_LOOK];
        const center = Stalker.centerOf(options.spawnPoint, preset);
        const sprite = Stalker.buildSprite(preset, options.spawnPoint);
        const body = Stalker.buildBody(preset, center, options.levelContext.getPhysicsWorld());
        // No light in stalker.json (a dark hunter); the neon Watcher and Maw looks carry a dim red one (owner's choice)
        const light = preset.light
            ? new DynamicLight({ ...body.getPosition() }, options.levelContext.getLightCollision(), { ...preset.light })
            : undefined;
        const particleEffect = preset.particleEffect ? new ParticleEffect({ ...preset.particleEffect }) : undefined;
        super({ type: EntityType.Stalker, sprite, body, light, particleEffect, containers: options.containers, services: options.levelContext.services });
        this.tint = preset.sprite.color;
        EntityUtils.syncEffectToSprite(this);
        this.particleEffect?.play();

        this.ctx = options.levelContext;
        this.nav = options.nav;
        this.strategy = options.strategy;
        this.speedScale = options.speedScale;
        this.brain = new StalkerBrain(options.strategy(), options.random);

        const g = Config.Stalker.glow;
        this.glow = createGlow(glowPhaseFor(options.spawnPoint.x, options.spawnPoint.y), g);
        this.halo = new PIXI.Sprite({ texture: PIXI.Texture.from(Config.Spritesheet.Textures.Particles.circleSoft), anchor: 0.5 });
        this.halo.blendMode = 'add';
        this.halo.tint = g.color;
        this.halo.width = this.halo.height = g.size * Config.PixelsPerMeter;
        this.haloBaseScale = this.halo.scale.x;
        this.halo.position.set(center.x * Config.PixelsPerMeter, center.y * Config.PixelsPerMeter);
        this.halo.alpha = this.glow.alpha;
        // Under the body, in the same (masked) container: it shows only where the player's light reaches
        const parent = options.containers.containerForEntity;
        parent.addChildAt(this.halo, parent.getChildIndex(this.sprite));
    }

    /** What it is doing (`?debug` readout). */
    get mode(): StalkerMode {
        return this.brain.mode;
    }

    /** LIDAR hits left. */
    get hitsLeft(): number {
        return this.hp;
    }

    /** It touched the player: true when that is a sting (it then backs off), false while it is still backing off. */
    sting(): boolean {
        return this.brain.touched();
    }

    /**
     * The current LIDAR pulse's front this frame. The first front of a pulse fired within hearing range alerts it;
     * the frame the front reaches it, it is hit unless rock hides its whole near side from the pulse's origin
     * (`pulseReachesDisc`, decided once per pulse). A hit costs one HP, stuns it and knocks it away from the origin
     * (on the next physics step).
     */
    onPulseFront(front: Readonly<PulseFront>): PulseOutcome {
        if (this.destroyed || this.hp <= 0) return 'none';
        const p = this.body!.getPosition();
        if (this.tracker.isNew(front)) this.brain.heard(front.originX, front.originY, p.x, p.y);

        const radius = Config.Stalker.radius;
        if (!this.tracker.reached(front, p.x, p.y, radius)) return 'none';

        // Rock shields it only when it hides the whole near side, not just the centre (RISK-6)
        if (!pulseReachesDisc(front.originX, front.originY, p.x, p.y, radius, this.wallBlocks)) return 'none';
        const dx = p.x - front.originX, dy = p.y - front.originY;
        const dist = Math.hypot(dx, dy);
        if (dist > radius) {
            this.knockX = dx / dist;
            this.knockY = dy / dist;
        }
        this.hp--;
        this.brain.hitBy(front.originX, front.originY);
        return this.hp <= 0 ? 'killed' : 'hit';
    }

    /** Per physics step: queued knockback, then (only while playing) senses → brain → steering. */
    protected override fixedUpdate(step: number): void {
        const body = this.body!;
        if (this.knockX !== 0 || this.knockY !== 0) {
            const speed = Config.Stalker.lidarHit.knockbackSpeed;
            body.setLinearVelocity(this.velocity.set(this.knockX * speed, this.knockY * speed));
            this.knockX = 0;
            this.knockY = 0;
        }
        // Physics also steps behind the exit card and while the new cave fades in: no head start, no chase there
        if (!this.ctx.isGameplayActive()) return;

        this.brain.setStrategy(this.strategy());
        const p = body.getPosition();
        const v = body.getLinearVelocity();
        const player = this.ctx.getPlayerPosition();
        const view = this.view;
        view.x = p.x;
        view.y = p.y;
        view.vx = v.x;
        view.vy = v.y;
        view.playerX = player.x;
        view.playerY = player.y;
        view.playerVisible = this.canSee(p, player);

        this.brain.step(view, step, this.nav, this.steer, this.speedScale());
        if (this.brain.stunned) return; // the knockback coasts out under damping
        steerVelocity(v.x, v.y, this.steer.vx, this.steer.vy, Config.Stalker.maxAccel, step, this.steer);
        body.setLinearVelocity(this.velocity.set(this.steer.vx, this.steer.vy));
    }

    /** Every rendered frame: the sprite and its glow at the interpolated pose, flashing while stunned. */
    override update(deltaTime: number, alpha: number): void {
        const pose = this.renderPose(alpha);
        this.sprite.x = pose.x * Config.PixelsPerMeter;
        this.sprite.y = pose.y * Config.PixelsPerMeter;
        EntityUtils.syncLightTo(this, pose);
        EntityUtils.syncEffectToSprite(this);
        const stunned = this.brain.stunned;
        if (stunned !== this.tintedStunned) {
            this.sprite.tint = stunned ? Config.Stalker.stunTint : this.tint;
            this.tintedStunned = stunned;
        }

        const glow = this.glow;
        stepGlow(glow, this.brain.mode, deltaTime, Config.Stalker.glow);
        this.halo.position.set(pose.x * Config.PixelsPerMeter, pose.y * Config.PixelsPerMeter);
        this.halo.alpha = glow.alpha;
        this.halo.scale.set(this.haloBaseScale * glow.scale);
    }

    /** The halo goes with the body (teardown: destroyed, not only detached). */
    override destroy(physicsManager: PhysicsManager): void {
        this.destroyHalo();
        super.destroy(physicsManager);
    }

    override gentlyDestroy(physicsManager: PhysicsManager): void {
        this.destroyHalo();
        super.gentlyDestroy(physicsManager);
    }

    private destroyHalo(): void {
        if (this.halo.destroyed) return;
        this.halo.removeFromParent();
        this.halo.destroy();
    }

    /** A clear line to the player within sight range (thin ray against the contour walls). */
    private canSee(p: Readonly<Point>, player: Readonly<Point>): boolean {
        const dx = player.x - p.x, dy = player.y - p.y;
        const dist = Math.hypot(dx, dy);
        if (dist > Config.Stalker.senses.sightRange) return false;
        if (dist < 1e-6) return true;
        this.dir.x = dx / dist;
        this.dir.y = dy / dist;
        return this.ctx.raycastWalls(p, this.dir, dist, this.rayHit) === null;
    }
}
