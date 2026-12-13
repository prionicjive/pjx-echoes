import { Color, Particle as PixiParticle, ParticleContainer, Texture } from 'pixi.js';
import { Point } from '../utils/types';
import { MathUtils } from '../utils/MathUtils';
import { ColorUtils } from '../utils/ColorUtils';
import { emissionFraction, particleReach } from './ParticleCulling';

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
    particleOptions: ParticleOptions;
}

interface Variance {
    min?: number;
    max?: number;
    absolute?: boolean;
}

interface ParticleOptions {
    maxAge: number;
    maxAgeVariance?: Variance;
    startAlpha: number;
    startAlphaVariance?: Variance;
    endAlpha: number;
    endAlphaVariance?: Variance;
    startScaleX: number;
    startScaleXVariance?: Variance;
    startScaleY: number;
    startScaleYVariance?: Variance;
    endScaleX: number;
    endScaleXVariance?: Variance;
    endScaleY: number;
    endScaleYVariance?: Variance;
    startTint: Color;
    startTintVariance?: {
        r?: Variance;
        g?: Variance;
        b?: Variance;
    };
    endTint: Color;
    endTintVariance?: {
        r?: Variance;
        g?: Variance;
        b?: Variance;
    };
    width: number;
    widthVariance?: Variance;
    height: number;
    heightVariance?: Variance;
    startSpeed: number;
    startSpeedVariance?: Variance;
    endSpeed: number;
    endSpeedVariance?: Variance;
    endDirection: { x: number, y: number };
    endDirectionVariance?: {
        x?: Variance;
        y?: Variance;
    };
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
    width: number;
    height: number;
}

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

    private emitPerSecond: number;
    private emitAngle: number;
    private spreadAmount: number;
    private emitRotationSpeed: number;
    private emitRotateClockwise: boolean;
    private burstCount: number;

    constructor(options: ParticleEffectOptions) {
        // Position, size and colour change every frame; the texture and anchor never do
        this.container = new ParticleContainer({ dynamicProperties: { position: true, vertex: true, color: true } });
        // `Texture.from` yields undefined for a frame missing from the loaded spritesheet (e.g. a stale cached
        // sprites.json after an update): warn and draw nothing instead of crashing the level build
        let texture: Texture | undefined = Texture.from(options.texture);
        if (!texture) {
            console.warn(`[particles] texture "${options.texture}" is not in the loaded spritesheet; effect will be invisible`);
            texture = Texture.EMPTY;
        }
        this.texWidth = texture.orig.width;
        this.texHeight = texture.orig.height;
        this.container.texture = texture;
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
                width: 0,
                height: 0,
            });
        }
    }

    setPosition(x: number, y: number): void {
        this.position.x = x;
        this.position.y = y;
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

            // Lerp speed and direction
            const speed = this.lerp(particle.startSpeed, particle.endSpeed, t);
            const directionX = this.lerp(particle.startDirection.x, particle.endDirection.x, t);
            const directionY = this.lerp(particle.startDirection.y, particle.endDirection.y, t);

            // Update position based on most recent velocity
            s.x += directionX * speed * dt;
            s.y += directionY * speed * dt;

            // Update alpha, scale and tint using per-particle variance values
            s.alpha = this.lerp(particle.startAlpha, particle.endAlpha, t);
            const scaleX = this.lerp(particle.startScaleX, particle.endScaleX, t);
            const scaleY = this.lerp(particle.startScaleY, particle.endScaleY, t);
            s.scaleX = particle.width * scaleX / this.texWidth;
            s.scaleY = particle.height * scaleY / this.texHeight;
            s.tint = ColorUtils.rgbToBgr(ColorUtils.lerpRgb01(particle.startTint, particle.endTint, t));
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

        // Apply variance to particle properties
        particle.maxAge = this.applyVariance(this.template.maxAge, this.template.maxAgeVariance);

        const emitAngle = -MathUtils.getRandomAngleInSpread(
            MathUtils.degreesToRadians(this.emitAngle), 
            MathUtils.degreesToRadians(this.spreadAmount)
        );
        particle.startDirection = { x: Math.cos(emitAngle), y: Math.sin(emitAngle) };

        // Apply variance to end direction
        particle.endDirection = {
            x: this.applyVariance(this.template.endDirection.x, this.template.endDirectionVariance?.x),
            y: this.applyVariance(this.template.endDirection.y, this.template.endDirectionVariance?.y)
        };

        // Apply variance to speed
        particle.startSpeed = this.applyVariance(this.template.startSpeed, this.template.startSpeedVariance);
        particle.endSpeed = this.applyVariance(this.template.endSpeed, this.template.endSpeedVariance);

        // Apply variance to scale
        particle.startScaleX = this.applyVariance(this.template.startScaleX, this.template.startScaleXVariance);
        particle.startScaleY = this.applyVariance(this.template.startScaleY, this.template.startScaleYVariance);
        particle.endScaleX = this.applyVariance(this.template.endScaleX, this.template.endScaleXVariance);
        particle.endScaleY = this.applyVariance(this.template.endScaleY, this.template.endScaleYVariance);

        // Apply variance to alpha
        particle.startAlpha = this.applyVariance(this.template.startAlpha, this.template.startAlphaVariance);
        particle.endAlpha = this.applyVariance(this.template.endAlpha, this.template.endAlphaVariance);

        // Apply variance to tint — stored as [r, g, b] in [0, 1] to avoid per-frame Color allocations
        particle.startTint = this.applyColorVariance(this.template.startTint, this.template.startTintVariance);
        particle.endTint = this.applyColorVariance(this.template.endTint, this.template.endTintVariance);

        // Apply variance to dimensions
        particle.width = this.applyVariance(this.template.width, this.template.widthVariance);
        particle.height = this.applyVariance(this.template.height, this.template.heightVariance);

        // Init the particle using the per-particle variance values computed above
        const s = particle.view;

        s.alpha = particle.startAlpha;
        s.x = this.prevPosition.x + (this.position.x - this.prevPosition.x) * along;
        s.y = this.prevPosition.y + (this.position.y - this.prevPosition.y) * along;
        s.scaleX = particle.width * particle.startScaleX / this.texWidth;
        s.scaleY = particle.height * particle.startScaleY / this.texHeight;
        s.tint = ColorUtils.rgbToBgr(this.packRgb(particle.startTint));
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

    /** Extracts [r, g, b] in [0, 1] range, applying per-channel variance. Called once at emit time. */
    private applyColorVariance(color: Color, variance?: { r?: Variance, g?: Variance, b?: Variance }): RgbTuple {
        const [r, g, b] = color.toRgbArray();
        return [
            this.applyVariance(r, variance?.r),
            this.applyVariance(g, variance?.g),
            this.applyVariance(b, variance?.b)
        ];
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
