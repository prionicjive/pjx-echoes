import * as PIXI from 'pixi.js';
import * as planck from 'planck';
import type { NavPath } from '../ai/NavGrid';
import { createGlow, glowPhaseFor, stepGlow, type GlowState } from '../ai/StalkerGlow';
import { StalkerBrain, steerVelocity, type StalkerMode, type StalkerStrategyName, type StalkerView, type Steer } from '../ai/StalkerBrain';
import { Config } from '../config/Config';
import { DEFAULT_STALKER_LOOK, type StalkerLookName } from '../config/StalkerLookNames';
import { StalkerLooks } from '../config/StalkerLooksConfig';
import { hitGlitch, hitPunch, stutterGlow, stutterOn, woundGlitch, woundGlow, type GlitchFrame } from '../level/StalkerFx';
import type { StalkerSilhouette } from '../level/StalkerFxLayer';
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
    private readonly brain: StalkerBrain;
    private readonly tracker = new PulseFrontTracker();
    private hp = Config.Stalker.hp;
    /** Unit knockback direction queued by a LIDAR hit, applied on the next physics step (0, 0 = none). */
    private knockX = 0;
    private knockY = 0;
    /** The sprite tint drawn last frame (the stun stutters it between white and the look's). */
    private drawnTint: number;
    /** The look's sprite tint (restored after the stun flash). */
    private readonly tint: number;
    /** The sprite's scale at its look's size (the hit punch kicks it from here). */
    private readonly spriteBaseScaleX: number;
    private readonly spriteBaseScaleY: number;
    /** Render seconds since the last LIDAR hit (#184: punch, stutter); large when never hit. */
    private hitAge = Infinity;
    /** Render seconds since spawn (the wounded halo's dropouts hash it). */
    private clock = 0;
    /** The ominous glow (#122): an additive halo under the body, breathing with its mode. Not a light. */
    private readonly halo: PIXI.Sprite;
    private readonly glow: GlowState;
    /** The halo's scale at its configured size (the breath swells it from here). */
    private readonly haloBaseScale: number;
    /** The glitch's red / cyan split copies of the body (#184), hidden while it is clean. */
    private readonly splitRed: PIXI.Sprite;
    private readonly splitCyan: PIXI.Sprite;
    /** Keeps this Stalker's glitch out of step with the others (from its spawn point). */
    private readonly glitchSalt: number;
    /** Split ring scale per unit of sprite scale. */
    private splitScale = 1;
    private readonly glitchFrame: GlitchFrame = { dx: 0, dy: 0, sx: 1, sy: 1, split: 0 };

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
        this.drawnTint = this.tint;
        this.spriteBaseScaleX = this.sprite.scale.x;
        this.spriteBaseScaleY = this.sprite.scale.y;
        EntityUtils.syncEffectToSprite(this);
        this.particleEffect?.play();

        this.ctx = options.levelContext;
        this.nav = options.nav;
        this.strategy = options.strategy;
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

        // The glitch's colour split: additive copies under the body, shown only on a glitch cut
        this.glitchSalt = Math.floor(glowPhaseFor(options.spawnPoint.y, options.spawnPoint.x) * 1000);
        this.splitRed = this.splitCopy(0xff1040);
        this.splitCyan = this.splitCopy(0x20e0ff);
    }

    /** One colour-split copy `dx` px beside the body (hidden when the glitch is clean). Allocation-free. */
    private placeSplit(copy: PIXI.Sprite, dx: number, sx: number, sy: number): void {
        copy.visible = dx !== 0;
        if (dx === 0) return;
        copy.position.set(this.sprite.x + dx, this.sprite.y);
        copy.scale.set(sx * this.splitScale, sy * this.splitScale);
    }

    /**
     * A colour-split ghost: a bright additive ring at the body's size (a tinted copy of the dark Void texture adds
     * almost nothing, so the split reads as the body's edge torn red / cyan).
     */
    private splitCopy(tint: number): PIXI.Sprite {
        const copy = new PIXI.Sprite({ texture: PIXI.Texture.from(Config.Spritesheet.Textures.Particles.ringSoft), anchor: 0.5 });
        copy.width = this.sprite.width;
        copy.height = this.sprite.height;
        this.splitScale = copy.scale.x / this.spriteBaseScaleX;
        copy.tint = tint;
        copy.blendMode = 'add';
        copy.visible = false;
        const parent = this.sprite.parent!;
        parent.addChildAt(copy, parent.getChildIndex(this.sprite));
        return copy;
    }

    /** What it is doing (`?debug` readout). */
    get mode(): StalkerMode {
        return this.brain.mode;
    }

    /** LIDAR hits left. */
    get hitsLeft(): number {
        return this.hp;
    }

    /** The sprite as drawn now, for the hit afterimage and the death collapse (#184, `StalkerFxLayer`). */
    silhouette(): StalkerSilhouette {
        const s = this.sprite;
        return {
            texture: s.texture,
            x: s.x, y: s.y,
            width: s.texture.width * this.spriteBaseScaleX,
            height: s.texture.height * this.spriteBaseScaleY,
            rotation: s.rotation,
            tint: this.tint,
        };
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
        return this.takeHit(front.originX, front.originY);
    }

    /**
     * `?debug` Hit / Kill Stalker buttons (#184 play-tests): the same hit a pulse fired from (ox, oy) would land, without
     * the pulse. Returns what it did (none once it is dead).
     */
    debugHit(ox: number, oy: number): PulseOutcome {
        if (this.destroyed || this.hp <= 0) return 'none';
        return this.takeHit(ox, oy);
    }

    /** One HP off, stunned, knocked away from (ox, oy) on the next step, and the hit's look restarted. */
    private takeHit(ox: number, oy: number): PulseOutcome {
        const p = this.body!.getPosition();
        const radius = Config.Stalker.radius;
        const dx = p.x - ox, dy = p.y - oy;
        const dist = Math.hypot(dx, dy);
        if (dist > radius) {
            this.knockX = dx / dist;
            this.knockY = dy / dist;
        }
        this.hp--;
        this.hitAge = 0;
        this.brain.hitBy(ox, oy);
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

        this.brain.step(view, step, this.nav, this.steer);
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
        const fx = Config.Stalker.hitFx;
        const step = deltaTime > 0 && Number.isFinite(deltaTime) ? deltaTime : 0;
        this.clock += step;
        this.hitAge += step;
        // #184: the body stutters white through the stun (first cut always white: the flash) and punches out
        const stunned = this.brain.stunned;
        const tint = stunned && stutterOn(this.hitAge, fx.stutter) ? Config.Stalker.stunTint : this.tint;
        if (tint !== this.drawnTint) {
            this.sprite.tint = tint;
            this.drawnTint = tint;
        }
        const wounds = Config.Stalker.hp - this.hp;
        // Round 3: a glitch shake right after a hit (jumps, stretches, red / cyan split), then tics while wounded
        const gf = this.glitchFrame;
        if (!hitGlitch(this.hitAge, this.glitchSalt, fx.glitch, gf)) woundGlitch(this.clock, wounds, this.glitchSalt, fx.glitch, gf);
        const ppm = Config.PixelsPerMeter;
        this.sprite.x += gf.dx * ppm;
        this.sprite.y += gf.dy * ppm;
        const punch = hitPunch(this.hitAge, fx.punch);
        const sx = this.spriteBaseScaleX * punch * gf.sx, sy = this.spriteBaseScaleY * punch * gf.sy;
        this.sprite.scale.set(sx, sy);
        const split = gf.split * ppm;
        this.placeSplit(this.splitRed, -split, sx, sy);
        this.placeSplit(this.splitCyan, split, sx, sy);

        const glow = this.glow;
        stepGlow(glow, this.brain.mode, deltaTime, Config.Stalker.glow);
        this.halo.position.set(this.sprite.x, this.sprite.y);
        // The halo stutters with the stun, then stays dimmer and sputters for every HP lost
        const hurt = stunned ? stutterGlow(this.hitAge, fx.stutter) : woundGlow(this.clock, wounds, fx.wound);
        this.halo.alpha = glow.alpha * hurt;
        this.halo.scale.set(this.haloBaseScale * glow.scale * hitPunch(this.hitAge, fx.haloPunch));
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
        for (const copy of [this.splitRed, this.splitCyan]) {
            if (copy.destroyed) continue;
            copy.removeFromParent();
            copy.destroy();
        }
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
