// Player.ts
/**
 * Represents the player entity in the game.
 * Handles physics body creation, sprite setup, and movement logic.
 *
 * @module Player
 */

import { bandForDepth, tintForBand, type DepthTintBand } from '../light/DepthTint';
import * as planck from 'planck';
import { Color, Texture } from 'pixi.js';
import { AscendantConfig } from '../config/AscendantConfig';
import type { LidarPulseStyle } from '../config/LidarConfig';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import { Config } from '../config/Config';
import type { SkinPreset } from '../config/SkinsConfig';
import { PlayerActions } from '../input/ActionMapping';
import { flickSpeedMetersPerSecond } from '../input/GestureRecognizer';
import { LevelContext } from '../level/LevelContext';
import { DynamicLight } from '../light/Light';
import { PlayerHealth } from '../light/PlayerHealth';
import { createLowLight, stepLowLight, type LowLightFrame } from '../light/LowLight';
import { ParticleEffect } from '../particles/ParticleEffect';
import type { PhysicsManager } from '../physics/PhysicsManager';
import { TrailHistory } from '../physics/TrailHistory';
import { inPointerStopZone, movementForce, pointerAtRest, snapSpeed, turnToward } from '../physics/movementForce';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { EntityType, BodyType } from './types';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { EntityUtils } from '../utils/EntityUtils';

export interface PlayerOptions {
    spawnPoint: Point,
    containers: EntityContainers,
    levelContext: LevelContext,
    /** Called with the player's body position (meters) when LIDAR should fire. */
    onFireLidar: (origin: Point, style?: LidarPulseStyle) => void,
    /** How fast the light (the player's health) fades while playing, meters per second (0 = never). */
    lightFadePerSecond: number,
}

export class Player extends BaseEntity {
    private readonly onFireLidar: (origin: Point, style?: LidarPulseStyle) => void;
    private readonly dynamicLight: DynamicLight;
    private readonly ctx: LevelContext;
    private lightFadePerSecond: number;
    /** The player's health (ARCH-7): canonical radius + stings; the light is driven toward `health.radius`. */
    readonly health: PlayerHealth;
    /** Low-light warning (guttering), stepped once per frame in `update`. */
    private readonly lowLight = createLowLight();
    private readonly lowLightFrame: LowLightFrame = { radiusMul: 1, alphaMul: 1 };
    /** The sprite's scale as built: the velocity stretch (#154) multiplies it. */
    private baseScaleX: number;
    private baseScaleY: number;
    /** The Sentry pickup's implosion (#154): it follows the orb from where it started (`implosionX/Y`, world px). */
    private implosion: ParticleEffect | null = null;
    /** The Ascendant look is on (#207): set once by `ascend()`, for the rest of this cave. */
    private ascended = false;
    /** The Ascendant look's orbiting motes, beside the trail (null until `ascend()`). */
    private motes: ParticleEffect | null = null;
    private implosionX = 0;
    private implosionY = 0;
    /** Where the player has been (meters, one point per physics step) and how long the trail lasts (ARCH-2a). */
    readonly trail: TrailHistory;

    /**
     * Steering command from the latest input frame (unit direction, intensity 0..1; 0 = none). Input frames and
     * physics steps run at different rates, so input only records it and `fixedUpdate` applies it on every step.
     */
    private steerX = 0;
    private steerY = 0;
    private steerIntensity = 0;
    /** Sting knockback (#255): the direction waiting for the next physics step (0, 0 = none), then steps of no steering. */
    private knockX = 0;
    private knockY = 0;
    private knockPending = false;
    private steerLockSteps = 0;
    /** The orb's sting pop (#255): seconds since it started, or -1 when none is playing. */
    private popTime = -1;
    /** This input frame snaps the velocity onto the steering direction (`PlayerActions.snapDirection`; `?debug` Snap off clears it for the mouse). */
    private steerSnap = true;
    /** `?debug` Turn A/B (v0.7.0 playtest, set by World each frame): steering turns the velocity at `Movement.weightyTurnDegPerSecond` instead of snapping it. */
    static weightyTurn = false;
    /** This frame's steering came from a pointer: its snap keeps only the speed already heading that way (`snapSpeed`). */
    private steerFromPointer = false;
    /** The held pointer's screen position last input frame (null when not held): a pointer passing over the orb does not stop it (`pointerAtRest`). */
    private lastHeldPointer: Point | null = null;
    /** Gamepad Thrust coast: unit stick direction the momentum turns toward, or no coast when `coastActive` is false. */
    private coastActive = false;
    private coastX = 0;
    private coastY = 0;
    /** The cave's depth band (#143): the light's colours are tinted by it. Null = the plain skin colours. */
    private depthBand: DepthTintBand | null = null;

    constructor(options: PlayerOptions) {
        const preset = EntitiesConfig.Player;
        const center = Player.centerOf(options.spawnPoint, preset);
        const skin = options.levelContext.services.skins.getActiveSkin();
        const sprite = Player.buildSprite(preset, options.spawnPoint, skin.ballColor);
        const body = Player.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        // Create the light (colors come from the active skin). Its options must stay this per-player copy: the light
        // mirrors the player's health (`PlayerHealth`) in `options.baseRadius` (a shared object would carry the damage
        // into every later cave).
        const light = new DynamicLight(
            {...body.getPosition()},
            options.levelContext.getLightCollision(),
            { ...EntitiesConfig.Player.light!, startColor: skin.lightStart, endColor: skin.lightEnd }
        );
        light.cullExempt = true; // Player polygon feeds the masked play lightmap / LightFalloffFilter: never skip its raycast

        // Create the trail (optional in player.json; colors come from the active skin)
        const baseEffect = EntitiesConfig.Player.particleEffect;
        const particleEffect = baseEffect ? new ParticleEffect({
            ...baseEffect,
            particleOptions: {
                ...baseEffect.particleOptions,
                startTint: new Color(skin.trailStart),
                endTint: new Color(skin.trailEnd),
            },
        }) : undefined;

        super({
            services: options.levelContext.services,
            type: EntityType.Player,
            sprite,
            body,
            light,
            particleEffect,
            containers: options.containers
        });

        this.onFireLidar = options.onFireLidar;
        this.baseScaleX = sprite.scale.x;
        this.baseScaleY = sprite.scale.y;
        this.dynamicLight = light;
        this.ctx = options.levelContext;
        this.lightFadePerSecond = options.lightFadePerSecond;
        this.health = new PlayerHealth(light.options.baseRadius, Config.Player);
        this.trail = new TrailHistory({
            stepSeconds: 1 / Config.Physics.Step.hz,
            initialSeconds: baseEffect?.particleOptions.maxAge ?? 0, // no trail in player.json: it starts at 0 and Sentries still grow it
            incrementSeconds: Config.Player.particleTrailMaxAgeIncrement,
            capSeconds: Config.Player.particleTrailMaxAgeCap,
        });

        // Set initial position
        EntityUtils.syncEffectToSprite(this);

        // Play the effect
        this.particleEffect?.play();
    }

    /**
     * Applies a skin to this live player: sprite tint, light colors, and trail palette.
     * Light colors go through Light.setColors (tweenables), never the Light directly.
     * Trail particles already in flight finish with their old colors; new ones use the new palette.
     */
    applySkin(skin: SkinPreset) {
        if (this.ascended) return; // the Ascendant look wins for the rest of the cave (the next cave takes the skin)
        this.sprite.tint = skin.ballColor;
        this.light?.setColors(tintForBand(skin.lightStart, this.depthBand), tintForBand(skin.lightEnd, this.depthBand));
        if (this.particleEffect) {
            this.particleEffect.template.startTint = new Color(skin.trailStart);
            this.particleEffect.template.endTint = new Color(skin.trailEnd);
            this.particleEffect.template.tint = undefined; // the skin's pair wins over a tint curve from PlayerTrail.json
        }
    }

    /**
     * The cave's depth (null in practice rooms): the light takes its depth band's tint (#143, pure `DepthTint`),
     * through `Light.setColors` like any skin change. The Ascendant look keeps its own colours.
     */
    setDepth(depth: number | null): void {
        this.depthBand = bandForDepth(depth, Config.GameFeel.DepthTint.bands);
        this.applySkin(this.services.skins.getActiveSkin());
    }

    /** True once the Ascendant look is on (#207). */
    isAscended(): boolean {
        return this.ascended;
    }

    /**
     * The Ascendant look (#207): the cave's last Stalker died, so the orb takes `player.ascendant.json`'s texture, size
     * and tint (the body stays the player's), its light restyles to that look's colours and timings and grows by
     * `AscendantConfig.lightScale` (a scale on the drawn radius; the health radius under it is unchanged), its LIDAR
     * pulses take `AscendantConfig.sonar` (looks only: same scan, reveal and hits),
     * and the trail hands over to the look's trail (the old one's particles finish) with orbiting motes beside it.
     * A flare and a ring mark the moment. Cosmetic only, once per Player (a new cave or a restart builds a plain one).
     */
    ascend(): void {
        if (this.ascended || this.destroyed) return;
        this.ascended = true;
        const look = AscendantConfig.look;
        const C = AscendantConfig;

        // The look's own size (its halo ring sits outside the body); the stretch scales from it
        const plain = EntitiesConfig.Player.sprite;
        this.baseScaleX *= look.sprite.widthInMeters / plain.widthInMeters;
        this.baseScaleY *= look.sprite.heightInMeters / plain.heightInMeters;
        this.sprite.texture = Texture.from(look.sprite.texture);
        this.sprite.tint = look.sprite.color;
        if (look.light) {
            const { baseRadius: _r, radiusVariance: _v, numRays: _n, ...style } = look.light;
            this.dynamicLight.restyle(style);
        }
        // A much bigger light (owner, 2026-12-12): a scale on the drawn radius, so health (`PlayerHealth`) is untouched
        this.dynamicLight.scaleRadiusTo(C.lightScale, C.lightScaleDuration);

        const layer = this.containers.containerForParticleEffects;
        if (layer) {
            if (look.particleEffect) {
                const old = this.particleEffect;
                const trail = new ParticleEffect({
                    ...look.particleEffect,
                    // Sentries keep lengthening it, like the plain trail
                    particleOptions: { ...look.particleEffect.particleOptions, maxAge: this.trail.lengthSeconds },
                });
                layer.addChild(trail.container);
                this.services.particles.addEffect(trail);
                this.particleEffect = trail;
                EntityUtils.syncEffectToSprite(this);
                trail.play();
                if (old) this.services.particles.gentlyRemoveEffect(old); // its particles in flight finish
            }
            const motes = new ParticleEffect(ParticleEffectsConfig[C.motes]);
            layer.addChild(motes.container);
            this.services.particles.addEffect(motes);
            motes.setPosition(this.sprite.x, this.sprite.y);
            motes.play();
            this.motes = motes;
            for (const burst of C.bursts) {
                this.services.particles.playBurst(layer, burst, { x: this.sprite.x, y: this.sprite.y });
            }
        }
    }

    override destroy(physicsManager: PhysicsManager) {
        this.dropMotes(false);
        super.destroy(physicsManager);
    }

    override gentlyDestroy(physicsManager: PhysicsManager) {
        this.dropMotes(true);
        super.gentlyDestroy(physicsManager);
    }

    private dropMotes(gentle: boolean): void {
        if (!this.motes) return;
        if (gentle) this.services.particles.gentlyRemoveEffect(this.motes);
        else this.services.particles.removeEffect(this.motes);
        this.motes = null;
    }

    handleInput(
        actions: PlayerActions,
        context: {
            levelPosition: Point,
            playerScreenPos: Point,
            /** Effective world scale (screen px per world px) */
            scale: number
        }
    ) {
        this.clearSteering(); // re-set below while a direction or the pointer is held
        this.steerSnap = actions.snapDirection;
        this.handleLidar(actions);
        const heldPointer = actions.attractorScreenPos && !actions.attractorHover ? actions.attractorScreenPos : null;
        if (actions.attractorScreenPos) {
            this.handleAttractorMove(actions.attractorScreenPos, actions.attractorHover, context);
        } else if (actions.swipeVelocityPx) {
            this.handleSwipe(actions.swipeVelocityPx, context.scale);
        } else if (actions.pointerReleasedScreenPos) {
            this.handlePointerRelease(actions.pointerReleasedScreenPos, context.levelPosition, context.scale);
        }
        this.lastHeldPointer = heldPointer ? { x: heldPointer.x, y: heldPointer.y } : null;
        if (actions.moveVector && !actions.attractorScreenPos) {
            this.handleDirectionalMove(actions.moveVector);
        } else if (actions.coastDirection && !actions.attractorScreenPos) {
            this.coastActive = true;
            this.coastX = actions.coastDirection.x;
            this.coastY = actions.coastDirection.y;
        }
    }

    private handleLidar(actions: PlayerActions) {
        if (!actions.fireLidar) return;
        const pos = this.body!.getPosition();
        this.onFireLidar({ x: pos.x, y: pos.y }, this.ascended ? AscendantConfig.sonar : undefined);
    }

    /** Analog stick / WASD: force in the given direction, scaled by stick magnitude. */
    private handleDirectionalMove(moveVector: Point) {
        const magnitude = Math.hypot(moveVector.x, moveVector.y);
        if (magnitude === 0) return;
        this.steer(moveVector.x / magnitude, moveVector.y / magnitude, Math.min(1, magnitude));
    }

    /**
     * Touch / mouse held (or the hovering cursor in the mouse follow scheme): pull toward the pointer. Inside the
     * stop zone a held pointer resting there stops the ball dead (with the direction snap on); a hovering cursor, or a
     * held one passing over the orb (`pointerAtRest`), lets it coast: a cursor resting on the ball would otherwise pin
     * it in place (#142, audit 9.2 follow-up 3).
     */
    private handleAttractorMove(
        target: Point,
        hover: boolean,
        context: { levelPosition: Point, playerScreenPos: Point, scale: number }
    ) {
        // Screen -> world pixels: undo the container offset, then the zoom scale
        const levelRelative = {
            x: (target.x - context.levelPosition.x) / context.scale,
            y: (target.y - context.levelPosition.y) / context.scale
        };
        const inStopZone = inPointerStopZone(context.playerScreenPos, target, context.scale, Config.PixelsPerMeter);

        const snaps = Config.Movement.instantlyChangeDirection && this.steerSnap;
        if (!inStopZone || !snaps) {
            if (!inStopZone || !hover) this.applyForceTowards(levelRelative);
        } else if (!hover && pointerAtRest(this.lastHeldPointer, target, Config.Movement.pointerStopRestPx)) {
            this.body!.setLinearVelocity(new planck.Vec2(0, 0));
        }
    }

    /** Non-swipe mouse release (existing mouse scheme; touch always coasts, FEEL-6): stop the player if released close enough. */
    private handlePointerRelease(releasedScreenPos: Point, levelPosition: Point, scale: number) {
        const targetPos = new planck.Vec2(
            (releasedScreenPos.x - levelPosition.x) / (Config.PixelsPerMeter * scale),
            (releasedScreenPos.y - levelPosition.y) / (Config.PixelsPerMeter * scale)
        );
        if (targetPos.sub(this.body!.getPosition()).length() <= Config.Movement.pointerReleaseStopDistance) {
            this.body!.setLinearVelocity(new planck.Vec2(0, 0));
        }
    }

    private handleSwipe(velocityInPixelsPerSecond: { x: number, y: number }, scale: number) {
        // Screen px/s -> meters/s (physics space). Dividing by zoom scale keeps a flick matching
        // the on-screen finger speed at every zoom level.
        const vx = velocityInPixelsPerSecond.x / (Config.PixelsPerMeter * scale);
        const vy = velocityInPixelsPerSecond.y / (Config.PixelsPerMeter * scale);
        const fingerSpeed = Math.hypot(vx, vy);
        if (fingerSpeed === 0) return;

        // A power curve damps slow flicks and lifts fast ones (#253)
        const speed = flickSpeedMetersPerSecond(fingerSpeed, Config.Movement.Gesture);
        this.body!.setLinearVelocity(new planck.Vec2(vx / fingerSpeed * speed, vy / fingerSpeed * speed));
    }

    private applyForceTowards(levelRelativePositionInPixels: Point) {
        const playerPos = this.body!.getPosition();
        const direction = PhysicsUtils.normalizeVector(new planck.Vec2(
            levelRelativePositionInPixels.x / Config.PixelsPerMeter - playerPos.x,
            levelRelativePositionInPixels.y / Config.PixelsPerMeter - playerPos.y
        ));
        this.steer(direction.x, direction.y, 1);
        this.steerFromPointer = true;
    }

    /** Records this input frame's steering; `fixedUpdate` applies it on every physics step until input changes it. */
    private steer(dirX: number, dirY: number, intensity: number) {
        this.steerX = dirX;
        this.steerY = dirY;
        this.steerIntensity = intensity;
    }

    /** Drops the steering command (each input frame starts here; World also calls it while input is locked). */
    clearSteering() {
        this.steerIntensity = 0;
        this.steerFromPointer = false;
        this.coastActive = false;
    }

    /** Wander Mode switched mid-cave (`World`): 0 stops the fade, the cave's rate restarts it. */
    setLightFade(perSecond: number): void {
        this.lightFadePerSecond = perSecond;
    }

    /**
     * Per physics step: Planck clears forces after every step, so the held steering force is re-applied on each
     * one (at 60 Hz exactly one step per frame, as before T14). The light (the player's health) fades, only while the
     * game is being played (not behind the exit card or the intro).
     */
    protected override fixedUpdate(step: number) {
        const at = this.body!.getPosition();
        this.trail.record(at.x, at.y);
        if (this.knockPending) {
            this.knockPending = false;
            const kb = Config.GameFeel.Sting.knockback;
            this.body!.setLinearVelocity(new planck.Vec2(this.knockX * kb.speed, this.knockY * kb.speed));
            this.steerLockSteps = Math.round(kb.steerLockSeconds / step);
        }
        if (this.steerLockSteps > 0) {
            this.steerLockSteps--; // Thrown clear: held steering would re-aim the velocity at once
        } else if (this.steerIntensity > 0) {
            this.applyDirectionalForce(new planck.Vec2(this.steerX, this.steerY), this.steerIntensity, step);
        } else if (this.coastActive) {
            // Gamepad Thrust, A up: the stick turns the coasting momentum (no force, so it still dwindles)
            const v = this.body!.getLinearVelocity();
            const maxTurn = (Config.Movement.thrustCoastTurnDegPerSecond * Math.PI / 180) * step;
            const turned = turnToward({ x: v.x, y: v.y }, { x: this.coastX, y: this.coastY }, maxTurn);
            this.body!.setLinearVelocity(new planck.Vec2(turned.x, turned.y));
        }
        if (this.lightFadePerSecond > 0 && this.ctx.isGameplayActive() && this.health.fade(this.lightFadePerSecond * step)) {
            this.dynamicLight.fadeBaseRadiusTo(this.health.radius);
        }
    }

    /**
     * A sting threw the player away from the Stalker at (`fromX`, `fromY`), meters (#255). Called from contact handling,
     * so the velocity is set on the next physics step, never inside one. Also starts the orb's pop. A Stalker exactly
     * on the player's centre throws it back along its own heading.
     */
    knockBackFrom(fromX: number, fromY: number): void {
        const at = this.body!.getPosition();
        let dx = at.x - fromX;
        let dy = at.y - fromY;
        let len = Math.hypot(dx, dy);
        if (!(len > 1e-6)) {
            const v = this.body!.getLinearVelocity();
            dx = -v.x;
            dy = -v.y;
            len = Math.hypot(dx, dy);
        }
        if (len > 1e-6) {
            this.knockX = dx / len;
            this.knockY = dy / len;
            this.knockPending = true;
        }
        this.popTime = 0;
    }

    /** A practice room's dim start (#256, `PracticeRoom.startLight`): health and light drop to `radius` at once. */
    startDim(radius: number): void {
        if (this.health.dimTo(radius)) this.dynamicLight.fadeBaseRadiusTo(this.health.radius);
    }

    /** The player's health: `PlayerHealth.radius`, meters (the target the light's tweens head for). */
    lightHealth(): number {
        return this.health.radius;
    }

    /** Stalker stings taken since this light was lit (a restart builds a new Player, so a new light starts at 0). */
    stingsTaken(): number {
        return this.health.stingsTaken;
    }

    /** True once the light is out (World then restarts the cave; a torch no longer relights it). */
    isLightOut(): boolean {
        return this.health.isOut();
    }

    /**
     * The light went out (World accepted the light-out): shrink what is left of it to nothing, so it visibly goes out
     * as the card fades in (#160). Health drops to 0, so it stays out.
     */
    snuffLight(): void {
        this.health.snuff();
        this.dynamicLight.decreaseBaseRadius(this.health.radius, 0, Config.Player.lightOutSnuffDuration);
    }

    /**
     * Shared movement physics: applies force along a unit direction and
     * (optionally) re-aims the current velocity at it, capped at max speed.
     * The force is constant per physics step (`movementForce`), never scaled by dt: world.step(dt) already
     * integrates it, and the step is fixed (`FixedStepClock`), so acceleration is the same at any refresh rate.
     *
     * @param direction - Unit vector of desired movement.
     * @param intensity - 0..1 scale on the force (stick magnitude).
     * @param step - Physics step, seconds (the weighty turn's rate is per second).
     */
    private applyDirectionalForce(direction: planck.Vec2, intensity: number, step: number) {
        const f = movementForce(direction, intensity);
        const force = new planck.Vec2(f.x, f.y);

        const currLinearVelocity = this.body!.getLinearVelocity();
        const speed: number = Math.min(currLinearVelocity.length(), Config.Movement.maxSpeed);

        if (Player.weightyTurn) {
            // Weighty turn (A/B): the momentum curves toward the new heading at a capped rate, keeping its speed
            const maxTurn = (Config.Movement.weightyTurnDegPerSecond * Math.PI / 180) * step;
            const v = speed > 0 ? PhysicsUtils.normalizeVector(currLinearVelocity).mul(speed) : currLinearVelocity;
            const turned = turnToward({ x: v.x, y: v.y }, { x: direction.x, y: direction.y }, maxTurn);
            this.body!.setLinearVelocity(new planck.Vec2(turned.x, turned.y));
        } else if (Config.Movement.instantlyChangeDirection && this.steerSnap) {
            // A pointer behind the heading keeps none of the speed (no hop toward the click); sticks and keys keep it all
            const kept = this.steerFromPointer ? snapSpeed(currLinearVelocity, direction, speed) : speed;
            this.body!.setLinearVelocity(PhysicsUtils.normalizeVector(force).mul(kept));
        } else if (speed !== 0 && !isNaN(speed)) {
            this.body!.setLinearVelocity(PhysicsUtils.normalizeVector(currLinearVelocity).mul(speed));
        }

        this.body!.applyForceToCenter(force);
    }

    /**
     * Every rendered frame: draws the sprite, light and trail at the body's interpolated pose (the camera follows the
     * sprite). LIDAR still fires from the body's real position.
     */
    override update(deltaTime: number, alpha: number) {
        const pose = this.renderPose(alpha);
        const low = stepLowLight(
            this.lowLight, deltaTime, this.health.radius, Config.Player.lightOutRadius, Config.GameFeel.LowLight,
            this.lowLightFrame,
        );
        this.dynamicLight.setGutter(low.radiusMul, low.alphaMul);
        this.sprite.x = pose.x * Config.PixelsPerMeter;
        this.sprite.y = pose.y * Config.PixelsPerMeter;
        if (this.popTime >= 0) this.popTime += deltaTime;
        this.applyStretch(pose.angle);

        EntityUtils.syncLightTo(this, pose);
        EntityUtils.syncEffectToSprite(this);
        this.motes?.setPosition(this.sprite.x, this.sprite.y);
        this.followImplosion();
    }

    /**
     * A restrained stretch along the velocity (#154, JUICE-11): up to `MicroLife.stretch` longer and as much narrower
     * at max speed. The orb is round, so turning the sprite to the heading only aims the stretch.
     */
    private applyStretch(angle: number): void {
        const v = this.body!.getLinearVelocity();
        const speed = Math.hypot(v.x, v.y);
        const s = Config.GameFeel.MicroLife.stretch * Math.min(1, speed / Config.Movement.maxSpeed);
        this.sprite.rotation = speed > 0.05 ? Math.atan2(v.y, v.x) : angle;
        const pop = this.popScale();
        this.sprite.scale.set(this.baseScaleX * (1 + s) * pop, this.baseScaleY * (1 - s) * pop);
    }

    /** The sting pop's scale this frame (#255): a quick swell that eases back, 1 when none is playing. */
    private popScale(): number {
        if (this.popTime < 0) return 1;
        const { scale, seconds } = Config.GameFeel.Sting.pop;
        const t = this.popTime / seconds;
        if (t >= 1) {
            this.popTime = -1;
            return 1;
        }
        // Up in the first 15%, then an ease-out back to rest
        const shape = t < 0.15 ? t / 0.15 : Math.pow(1 - (t - 0.15) / 0.85, 2);
        return 1 + scale * shape;
    }

    /** The Sentry implosion's motes close in on the orb where it is now, not where it was picked up. */
    private followImplosion(): void {
        const fx = this.implosion;
        if (!fx) return;
        if (!fx.isPlaying()) {
            this.implosion = null;
            return;
        }
        fx.container.position.set(this.sprite.x - this.implosionX, this.sprite.y - this.implosionY);
    }

    /** Sentry pickup (#154, JUICE-12): violet motes pulled into the orb. The pool may be full: then none. */
    private playImplosion(): void {
        const p = this.body!.getPosition();
        const x = p.x * Config.PixelsPerMeter;
        const y = p.y * Config.PixelsPerMeter;
        const fx = this.services.particles.playBurst(this.containers.containerForEntity, 'SentryImplosion', { x, y });
        if (!fx) return;
        this.implosion = fx;
        this.implosionX = x;
        this.implosionY = y;
    }

    onPickup(type: BodyType) {
        switch (type) {
            case EntityType.Torch:
                // A light that is out stays out: the restart card is already on its way
                if (!this.health.heal()) break;
                // Grow the light, overshooting the new size slightly before settling
                this.dynamicLight.pulseBaseRadius(
                    this.health.radius,
                    Config.Player.maxLightRadius,
                    Config.GameFeel.TorchPulse.overshoot,
                    Config.GameFeel.TorchPulse.riseDuration,
                    Config.GameFeel.TorchPulse.settleDuration
                );
                break;
            case EntityType.Stalker: // the sting
                // Shrink the light; the third sting puts it out, whatever its size
                this.health.sting();
                this.dynamicLight.decreaseBaseRadius(
                    this.health.radius,
                    0,
                    Config.Player.lightChangeDuration
                );
                // Brief stutter on top (multiplier channels, so it doesn't fight the shrink tween)
                this.dynamicLight.flickerSting(
                    Config.GameFeel.Sting.flicker.radiusDip,
                    Config.GameFeel.Sting.flicker.alphaDip,
                    Config.GameFeel.Sting.flicker.duration
                );
                break;
            case EntityType.Sentry:
                // The trail lasts longer (capped); the particle trail's lifetime follows it
                this.trail.lengthen();
                if (this.particleEffect) this.particleEffect.template.maxAge = this.trail.lengthSeconds;
                this.playImplosion();
                break;
            default:
                break;
        }
    }
}
