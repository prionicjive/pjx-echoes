import { Color, Particle as PixiParticle, ParticleContainer, Texture } from 'pixi.js';
import { Point } from '../utils/types';
import { MathUtils } from '../utils/MathUtils';
import { ColorUtils } from '../utils/ColorUtils';
import { emissionFraction, particleReach } from './ParticleCulling';
import { ColorCurve, ColorCurveSpec, Curve, CurveSpec, resolveColorCurve, resolveCurve } from './Curve';

export interface ParticleEffectOptions {
    texture: string;
    maxParticles?: number;
    emitPerSecond?: number;
    duration?: number;
    emitAngle: number;
    spreadAmount: number;
    emitRotationSpeed?: number;
    emitRotateClockwise?: boolean;
    /** One-shot mode: emit this many particles at once on play(), then stop emitting (pool recycles it when they die). */
    burstCount?: number;
    /** Per-type cap on pooled instances (defaults to ParticleEffectManager.MAX_POOL_SIZE). */
    maxPoolSize?: number;
    /** `add` makes overlapping particles brighten each other (glowing gas, embers); default `normal`. */
    blendMode?: 'normal' | 'add';
    particleOptions: ParticleOptions;
}

interface Variance {
    min?: number;
    max?: number;
    absolute?: boolean;
}

type ChannelVariance = { r?: Variance; g?: Variance; b?: Variance };

/**
 * Where a particle is born around the emitter (#188): a disc or ring of `radius` px (`innerRadius` 0 by default),
 * points spread evenly over its area. `direction` picks its starting heading: the emitter's angle and spread (`emit`,
 * the default), away from the centre (`outward`), toward it (`inward`) or around it, clockwise on screen (`tangent`).
 */
interface SpawnShape {
    radius: number;
    innerRadius?: number;
    direction?: 'emit' | 'outward' | 'inward' | 'tangent';
}

/**
 * How one particle looks over its life. Each animated property is either a curve over life (`alpha`, `scaleX`,
 * `scaleY`, `speed`, `tint`, `rotation`: a `Curve` or its keys as plain data, see `Curve`, #188) or the older start / end pair, a straight line. A curve
 * wins over its pair; its `*Variance` multiplies the whole curve per particle. Properties left out keep their default:
 * alpha 1, scale 1, speed 0, white, no rotation.
 */
export interface ParticleOptions {
    maxAge: number;
    maxAgeVariance?: Variance;

    alpha?: CurveSpec;
    alphaVariance?: Variance;
    startAlpha?: number;
    startAlphaVariance?: Variance;
    endAlpha?: number;
    endAlphaVariance?: Variance;

    /** Multiplies the width over life; `scaleVariance` multiplies both axes by one draw, keeping the shape. */
    scaleX?: CurveSpec;
    scaleY?: CurveSpec;
    scaleVariance?: Variance;
    startScaleX?: number;
    startScaleXVariance?: Variance;
    startScaleY?: number;
    startScaleYVariance?: Variance;
    endScaleX?: number;
    endScaleXVariance?: Variance;
    endScaleY?: number;
    endScaleYVariance?: Variance;

    tint?: ColorCurveSpec;
    tintVariance?: ChannelVariance;
    startTint?: Color;
    startTintVariance?: ChannelVariance;
    endTint?: Color;
    endTintVariance?: ChannelVariance;

    width: number;
    widthVariance?: Variance;
    height: number;
    heightVariance?: Variance;

    /** px/s. */
    speed?: CurveSpec;
    speedVariance?: Variance;
    startSpeed?: number;
    startSpeedVariance?: Variance;
    endSpeed?: number;
    endSpeedVariance?: Variance;
    /** The heading the particle turns toward over its life (a straight line from its emitted heading). Left out: it keeps that heading. */
    endDirection?: { x: number, y: number };
    endDirectionVariance?: {
        x?: Variance;
        y?: Variance;
    };

    /** Degrees turned over life, added to the spawn rotation; `rotationVariance` multiplies it (a negative min spins some the other way). */
    rotation?: CurveSpec;
    rotationVariance?: Variance;
    /** Degrees at birth, drawn evenly between min and max (absolute). Default 0. */
    spawnRotation?: { min: number; max: number };

    /** Born around the emitter instead of at it. */
    spawn?: SpawnShape;
}

// Tint channels stored as pre-extracted [r, g, b] in [0, 1] range — avoids per-frame Color allocations
type RgbTuple = [number, number, number];

interface Particle {
    /** Drawn only while alive: the effect's `ParticleContainer` holds exactly its live particles. */
    view: PixiParticle;
    alive: boolean;
    age: number;
    maxAge: number;
    startDirection: { x: number, y: number };
    endDirection: { x: number, y: number };
    /** With a curve, the start* field holds the particle's multiplier on it and end* is unused. */
    startSpeed: number;
    endSpeed: number;
    startScaleX: number;
    startScaleY: number;
    endScaleX: number;
    endScaleY: number;
    startAlpha: number;
    endAlpha: number;
    startTint: RgbTuple;
    endTint: RgbTuple;
    /** Radians at birth, and the multiplier on the rotation curve. */
    spawnRotation: number;
    rotationScale: number;
    width: number;
    height: number;
}

const WHITE = new Color(0xffffff);
const DEG = Math.PI / 180;
/** Scratch for a tint curve's value (one effect updates at a time). */
const tintScratch: RgbTuple = [0, 0, 0];

export class ParticleEffect {
    private _isPlaying: boolean = false;

    private timeElapsed: number = 0;
    private accum: number = 0;
    /**
     * A `ParticleContainer` (no per-sprite scene graph, #106): emits and deaths change only its particle list, never
     * the stage's draw list, which every `Sprite` `visible` flip used to rebuild.
     */
    public container: ParticleContainer;
    public template: ParticleOptions;
    private particlePool: Particle[] = [];
    /** Live particles in emission order (the container's `particleChildren` mirror it). */
    private activeParticles: Particle[] = [];
    /** Set when a particle is emitted or dies: the container's list is resynced at the end of `update()`. */
    private particlesChanged = false;
    /** Texture width / height in px: a particle's scale is its size in px over these. */
    private readonly texWidth: number;
    private readonly texHeight: number;
    private maxParticles: number;
    private position: Point = { x: 0, y: 0 };
    /** Emitter position at the end of the previous update: a frame's emissions are spread from here (RISK-7). */
    private prevPosition: Point = { x: 0, y: 0 };
    /** False until the first update after `play()`: an owner may position the effect only after starting it. */
    private prevValid = false;
    private numAliveParticles: number = 0;
    private emissionStopped: boolean = false;
    private emptyCallback?: () => void;

    // Behavioral properties of the effect
    public duration?: number;

    /** Particles currently alive (`?debug` overlay counter). */
    get aliveParticleCount(): number {
        return this.numAliveParticles;
    }

    /** Preallocated particles (`?debug` overlay counter). */
    get particleCapacity(): number {
        return this.maxParticles;
    }

    /** The template's curves, built (`resolveCurve`): refreshed once per update and emit, since the template can be swapped. */
    private readonly curves: {
        alpha?: Curve; scaleX?: Curve; scaleY?: Curve; speed?: Curve; rotation?: Curve; tint?: ColorCurve;
    } = {};

    private emitPerSecond: number;
    private emitAngle: number;
    private spreadAmount: number;
    private emitRotationSpeed: number;
    private emitRotateClockwise: boolean;
    private burstCount: number;

    constructor(options: ParticleEffectOptions) {
        // Position, size and colour change every frame; the texture and anchor never do. Rotation only when it is used.
        const rotates = options.particleOptions.rotation !== undefined || options.particleOptions.spawnRotation !== undefined;
        this.container = new ParticleContainer({ dynamicProperties: { position: true, vertex: true, color: true, rotation: rotates } });
        const texture = Texture.from(options.texture);
        this.texWidth = texture.orig.width;
        this.texHeight = texture.orig.height;
        this.container.texture = texture;
        if (options.blendMode === 'add') this.container.blendMode = 'add';
        this.burstCount = options.burstCount ?? 0;
        this.maxParticles = options.maxParticles ?? Math.max(100, this.burstCount);
        this.template = { ...options.particleOptions };

        this.emitPerSecond = options.emitPerSecond ?? 30;
        this.emitAngle = options.emitAngle ?? 0;
        this.spreadAmount = options.spreadAmount ?? 0;
        this.duration = options.duration;
        this.emitRotationSpeed = options.emitRotationSpeed ?? 0;
        this.emitRotateClockwise = options.emitRotateClockwise ?? true;

        for (let i = 0; i < this.maxParticles; i++) {

            const view = new PixiParticle({ texture, anchorX: 0.5, anchorY: 0.5 });

            // Make a default particle, considering it will have its internals changed upon emission
            this.particlePool.push({
                view,
                alive: false,
                age: 0,
                maxAge: 0,
                startDirection: { x: 0, y: 0 },
                endDirection: { x: 0, y: 0 },
                startSpeed: 0,
                endSpeed: 0,
                startScaleX: 0,
                startScaleY: 0,
                endScaleX: 0,
                endScaleY: 0,
                startAlpha: 0,
                endAlpha: 0,
                startTint: [0, 0, 0],
                endTint: [0, 0, 0],
                spawnRotation: 0,
                rotationScale: 0,
                width: 0,
                height: 0,
            });
        }
    }

    setPosition(x: number, y: number): void {
        this.position.x = x;
        this.position.y = y;
    }

    /** Aims the emitter (degrees, counter-clockwise on screen from +x): a burst aimed per play (`playBurst`). */
    setEmitAngle(degrees: number): void {
        this.emitAngle = degrees;
    }

    /** Emitter position, world px (culling). */
    get x(): number { return this.position.x; }
    get y(): number { return this.position.y; }

    /** How far from the emitter its particles can be drawn (px; `particleReach`, read live: the player trail grows). */
    get reach(): number {
        return particleReach(this.template);
    }

    /**
     * Still emitting from where it was last frame (a torch, a switch, a resting Sentry): when such an effect is off
     * screen, skipping its update changes nothing anyone sees (#149). A burst or a moving emitter keeps updating.
     */
    isStaticEmitter(): boolean {
        return this._isPlaying && !this.emissionStopped && this.prevValid
            && this.position.x === this.prevPosition.x && this.position.y === this.prevPosition.y;
    }

    play() {
      if (this._isPlaying) return;

      this._isPlaying = true;
      this.emissionStopped = false;
      this.timeElapsed = 0;
      this.prevValid = false;

      // Start everything off by emitting a single particle
      // with the assumption that the emit per second really
      // wants something from the get-go
      this._emitOne();

      // One-shot burst: emit the rest right now and never emit again
      if (this.burstCount > 0) {
          for (let i = 1; i < this.burstCount; i++) this._emitOne();
          this.stopEmission();
          this.syncContainer(); // draw the burst this frame, even if update() runs after the render
          return;
      }

      // Reset the accumulator to a random value between 0 and the emit interval
      // This staggers the emissions for multiple effects
      this.accum = Math.random() * (1 / this.emitPerSecond);
    }

    pause() {
        this._isPlaying = false;
    }

    stop() {
      // Stop the effect from playing
      this._isPlaying = false;

      // As a precaution, stop emission
      this.stopEmission();

      // Mark all active particles dead so the pool can reuse them, and draw none
      for (const particle of this.activeParticles) particle.alive = false;
      this.activeParticles.length = 0;
      this.numAliveParticles = 0;
      this.syncContainer();
    }

    isPlaying(): boolean {
        return this._isPlaying;
    }

    update(dt: number): void {
        // If we're not playing, do nothing
        if (!this._isPlaying) return;
        this.resolveCurves();
        
        // If there is a finite duration to be had, see if we've crossed that threshold and stop emission if need be
        if (this.duration !== undefined) {
            this.timeElapsed += dt;
            if (this.timeElapsed >= this.duration) {
                this.stopEmission();
            }
        }

        this.accum += dt;
        const emitInterval = 1 / this.emitPerSecond;
        if (!this.prevValid) {
            this.prevPosition.x = this.position.x;
            this.prevPosition.y = this.position.y;
            this.prevValid = true;
        }

        // Keep emitting particles until told not to
        if (!this.emissionStopped) {
            while (this.accum >= emitInterval) {
                this.accum -= emitInterval;
                // RISK-7: place it where the emitter was when it fell due, between last frame's position and this one
                this._emitOne(emissionFraction(this.accum, dt));
            }
        }
        this.prevPosition.x = this.position.x;
        this.prevPosition.y = this.position.y;

        // Update properties to the emitter itself

        // Rotate the emitter
        this.emitAngle += this.emitRotationSpeed * dt * (this.emitRotateClockwise ? 1 : -1);
        if (this.emitAngle > 360) {
            this.emitAngle -= 360;
        } else if (this.emitAngle < 0) {
            this.emitAngle += 360;
        }

        // For all active particles...
        const active = this.activeParticles;
        let kept = 0;
        for (let i = 0; i < active.length; i++) {
            const particle = active[i];
            if (!particle.alive) {
                this.particlesChanged = true;
                continue;
            }
            particle.age += dt;
            const t = particle.age / particle.maxAge;

            if (t >= 1) {
                particle.alive = false;
                this.numAliveParticles--;
                this.particlesChanged = true;
                continue;
            }
            active[kept++] = particle;

            const s = particle.view;
            const c = this.curves;

            // Speed and heading
            const speed = c.speed ? particle.startSpeed * c.speed.evaluate(t) : this.lerp(particle.startSpeed, particle.endSpeed, t);
            const directionX = this.lerp(particle.startDirection.x, particle.endDirection.x, t);
            const directionY = this.lerp(particle.startDirection.y, particle.endDirection.y, t);

            // Update position based on most recent velocity
            s.x += directionX * speed * dt;
            s.y += directionY * speed * dt;

            this.applyLook(particle, t);
        }
        active.length = kept;
        if (this.particlesChanged) this.syncContainer();

        // If the emission has stopped and all particles are dead, call the callback
        if (this.emissionStopped && this.numAliveParticles === 0 && this.emptyCallback) {
            this.emptyCallback();
        }
    }

    destroy() {
      // The texture is the shared spritesheet frame: never destroy it here
      this.container.destroy();
      this.particlePool = [];
      this.activeParticles.length = 0;
    }

    /** Makes the container draw exactly the live particles, in emission order. */
    private syncContainer(): void {
        this.particlesChanged = false;
        const views = this.container.particleChildren;
        views.length = 0;
        for (let i = 0; i < this.activeParticles.length; i++) views.push(this.activeParticles[i].view);
        this.container.update();
    }

    /**
     * Set a callback to be called when all particles are dead.
     * @param callback The callback to be called when all particles are dead.
     */
    onEmpty(callback: (() => void) | undefined): void {
        this.emptyCallback = callback;
    }

    /**
     * Stop emission of new particles.
     */
    stopEmission(): void {
        this.emissionStopped = true;
    }

    /** `along`: 0 = the emitter's previous position, 1 = its current one (default). */
    private _emitOne(along = 1): void {
        const particle = this.getNextParticle();
        if (!particle) {
          return;
        }

        // Ready the particle
        this.readyParticle(particle, along);
        this.numAliveParticles++;
    }

    private getNextParticle(): Particle | null {
      // Try to find a dead particle
      for (const p of this.particlePool) {
          if (!p.alive) {
              p.alive = true;
              this.activeParticles.push(p);
              this.particlesChanged = true;
              return p;
          }
      }
      return null; // Pool exhausted
  }

    private readyParticle(particle: Particle, along: number): void {
        particle.alive = true;
        particle.age = 0;

        const o = this.template;
        this.resolveCurves();
        // Apply variance to particle properties
        particle.maxAge = this.applyVariance(o.maxAge, o.maxAgeVariance);

        // Birth place and heading: at the emitter (or on its spawn shape), between last frame's position and this one
        let x = this.prevPosition.x + (this.position.x - this.prevPosition.x) * along;
        let y = this.prevPosition.y + (this.position.y - this.prevPosition.y) * along;
        const shape = o.spawn;
        let dirX: number, dirY: number;
        let around = 0;
        if (shape) {
            around = Math.random() * Math.PI * 2;
            const inner = shape.innerRadius ?? 0;
            const r = Math.sqrt(inner * inner + Math.random() * (shape.radius * shape.radius - inner * inner)); // even over the area
            x += Math.cos(around) * r;
            y += Math.sin(around) * r;
        }
        const heading = shape?.direction ?? 'emit';
        if (heading === 'emit') {
            const emitAngle = -MathUtils.getRandomAngleInSpread(
                MathUtils.degreesToRadians(this.emitAngle),
                MathUtils.degreesToRadians(this.spreadAmount)
            );
            dirX = Math.cos(emitAngle);
            dirY = Math.sin(emitAngle);
        } else if (heading === 'tangent') {
            dirX = -Math.sin(around);
            dirY = Math.cos(around);
        } else {
            const sign = heading === 'outward' ? 1 : -1;
            dirX = sign * Math.cos(around);
            dirY = sign * Math.sin(around);
        }
        particle.startDirection.x = dirX;
        particle.startDirection.y = dirY;

        // The heading it turns toward (with variance); none given: it keeps its own
        particle.endDirection.x = o.endDirection ? this.applyVariance(o.endDirection.x, o.endDirectionVariance?.x) : dirX;
        particle.endDirection.y = o.endDirection ? this.applyVariance(o.endDirection.y, o.endDirectionVariance?.y) : dirY;

        // Speed: a curve's multiplier, or the start / end pair
        if (o.speed) {
            particle.startSpeed = this.applyVariance(1, o.speedVariance);
        } else {
            particle.startSpeed = this.applyVariance(o.startSpeed ?? 0, o.startSpeedVariance);
            particle.endSpeed = this.applyVariance(o.endSpeed ?? o.startSpeed ?? 0, o.endSpeedVariance);
        }

        // Scale: one multiplier for both axes' curves (the shape holds), or each pair's own variance
        const scaleMul = this.applyVariance(1, o.scaleVariance);
        if (o.scaleX) {
            particle.startScaleX = scaleMul;
        } else {
            particle.startScaleX = this.applyVariance(o.startScaleX ?? 1, o.startScaleXVariance);
            particle.endScaleX = this.applyVariance(o.endScaleX ?? o.startScaleX ?? 1, o.endScaleXVariance);
        }
        if (o.scaleY) {
            particle.startScaleY = scaleMul;
        } else {
            particle.startScaleY = this.applyVariance(o.startScaleY ?? 1, o.startScaleYVariance);
            particle.endScaleY = this.applyVariance(o.endScaleY ?? o.startScaleY ?? 1, o.endScaleYVariance);
        }

        // Alpha
        if (o.alpha) {
            particle.startAlpha = this.applyVariance(1, o.alphaVariance);
        } else {
            particle.startAlpha = this.applyVariance(o.startAlpha ?? 1, o.startAlphaVariance);
            particle.endAlpha = this.applyVariance(o.endAlpha ?? o.startAlpha ?? 1, o.endAlphaVariance);
        }

        // Tint, stored as [r, g, b] in [0, 1] to avoid per-frame Color allocations (with a curve: per-channel multipliers)
        if (o.tint) {
            this.applyColorVariance(WHITE, o.tintVariance, particle.startTint);
        } else {
            this.applyColorVariance(o.startTint ?? WHITE, o.startTintVariance, particle.startTint);
            this.applyColorVariance(o.endTint ?? o.startTint ?? WHITE, o.endTintVariance, particle.endTint);
        }

        // Rotation
        particle.spawnRotation = o.spawnRotation ? MathUtils.getRandomFloat(o.spawnRotation.min, o.spawnRotation.max) * DEG : 0;
        particle.rotationScale = this.applyVariance(1, o.rotationVariance);

        // Apply variance to dimensions
        particle.width = this.applyVariance(o.width, o.widthVariance);
        particle.height = this.applyVariance(o.height, o.heightVariance);

        particle.view.x = x;
        particle.view.y = y;
        this.applyLook(particle, 0);
    }

    private resolveCurves(): void {
        const o = this.template, c = this.curves;
        c.alpha = resolveCurve(o.alpha);
        c.scaleX = resolveCurve(o.scaleX);
        c.scaleY = resolveCurve(o.scaleY);
        c.speed = resolveCurve(o.speed);
        c.rotation = resolveCurve(o.rotation);
        c.tint = resolveColorCurve(o.tint);
    }

    /** Alpha, size, tint and rotation at life fraction `t`, from the template's curves or the particle's pairs. No allocation. */
    private applyLook(particle: Particle, t: number): void {
        const o = this.curves;
        const s = particle.view;
        s.alpha = o.alpha ? particle.startAlpha * o.alpha.evaluate(t) : this.lerp(particle.startAlpha, particle.endAlpha, t);
        const scaleX = o.scaleX ? particle.startScaleX * o.scaleX.evaluate(t) : this.lerp(particle.startScaleX, particle.endScaleX, t);
        const scaleY = o.scaleY ? particle.startScaleY * o.scaleY.evaluate(t) : this.lerp(particle.startScaleY, particle.endScaleY, t);
        s.scaleX = particle.width * scaleX / this.texWidth;
        s.scaleY = particle.height * scaleY / this.texHeight;
        if (o.tint) {
            o.tint.evaluateInto(t, tintScratch);
            const m = particle.startTint;
            tintScratch[0] *= m[0];
            tintScratch[1] *= m[1];
            tintScratch[2] *= m[2];
            s.tint = ColorUtils.rgbToBgr(this.packRgb(tintScratch));
        } else {
            s.tint = ColorUtils.rgbToBgr(ColorUtils.lerpRgb01(particle.startTint, particle.endTint, t));
        }
        s.rotation = o.rotation ? particle.spawnRotation + particle.rotationScale * o.rotation.evaluate(t) * DEG : particle.spawnRotation;
    }

    private applyVariance(base: number, variance?: Variance): number {
      if (!variance) return base;
      
      if (variance.absolute) {
          const min = variance.min ?? base;
          const max = variance.max ?? base;
          return MathUtils.getRandomFloat(min, max);
      } else {
          const min = variance.min ?? 1;
          const max = variance.max ?? 1;
          return base * MathUtils.getRandomFloat(min, max);
      }
    }

    /** Writes [r, g, b] in [0, 1] range into `out`, applying per-channel variance. Called once at emit time. */
    private applyColorVariance(color: Color, variance: ChannelVariance | undefined, out: RgbTuple): void {
        out[0] = this.applyVariance(color.red, variance?.r);
        out[1] = this.applyVariance(color.green, variance?.g);
        out[2] = this.applyVariance(color.blue, variance?.b);
    }

    private lerp(a: number, b: number, t: number): number {
        return a + (b - a) * t;
    }

    /** Packs a [0, 1] RGB tuple into a 0xRRGGBB hex number. Clamps channels to [0, 1]. No allocation. */
    private packRgb([r, g, b]: RgbTuple): number {
        const ri = Math.round(Math.max(0, Math.min(1, r)) * 255);
        const gi = Math.round(Math.max(0, Math.min(1, g)) * 255);
        const bi = Math.round(Math.max(0, Math.min(1, b)) * 255);
        return (ri << 16) | (gi << 8) | bi;
    }

}
