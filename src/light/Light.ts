import * as PIXI from 'pixi.js';
import gsap from 'gsap';
import { SpriteUtils } from '../utils/SpriteUtils';
import { Config } from '../config/Config';
import { GraphicsUtils } from '../utils/GraphicsUtils';
import { LightUtils } from '../utils/LightUtils';
import { Point, Segment } from '../utils/types';
import { LightCollisionData, gatherNearbySegments } from '../utils/SpatialGrid';
import { ViewBounds, isLightInView } from './LightCulling';
import { EntityUtils } from '../utils/EntityUtils';

export interface LightOptions {
    baseRadius: number;
    startColor: number;
    endColor: number;
    radiusVariance: number;
    baseAlpha: number;
    alphaVariance: number;
    numRays: number;

    // TODO Put properties for tween durations somewhere else?
    flickerAlphaDuration: number;
    flickerAlphaDurationVariance: number;
    flickerRadiusDuration?: number;
    flickerRadiusDurationVariance?: number;
    oscillateColorDuration: number;
    oscillateColorDurationVariance: number;
    oscillateColorDelay: number;
    oscillateColorDelayVariance: number;
}

/**
 * Base Light class. isFadingOut is true if the light is in the process of being faded out and destroyed.
 */
export class Light {
    /**
     * True if this light is currently fading out and should not be updated or rendered.
     */
    public isFadingOut: boolean = false;
    public sprite: PIXI.Sprite;
    public mask: PIXI.Graphics;
    protected pos: Point;
    public id: string = "";
    protected collisionData: LightCollisionData;
    /** Radial vertex fan [x0, y0, x1, y1, ...] in world meters; one reusable buffer per light. */
    protected polygon: Float32Array;
    protected polygonCount: number = 0;
    /** Reusable scratch for spatial queries (only the first `lastNearbySegmentCount` entries are valid). */
    protected nearby: Segment[] = [];
    /** Never skip raycasting for this light (the player light feeds masking). */
    public cullExempt: boolean = false;

    // Hold config options to reference back to
    public options: LightOptions;

    // Key components that could possibly be modified
    public radius: number;
    protected alpha: number;
    protected tint: number;

    // Needed for tweens
    protected colorTween?: gsap.core.Tween;
    protected radiusTween?: gsap.core.Tween;
    protected alphaTween?: gsap.core.Tween;
    // radiusMul / alphaMul are transient multiplier channels (default 1) for one-off effects like the Anti
    // flicker, so they never fight the base radius tween or the endless alpha flicker loop.
    protected tweenables: { radius: number; tint: number; alpha: number; radiusMul: number; alphaMul: number };

    // Set to true whenever the polygon buffer changes; render() skips the polygon redraw when false
    protected isDirty: boolean = true;

    // Gentle-removal fade (LightManager.gentlyRemoveLight). Owned here so destroy() always kills it.
    private fadeTween?: gsap.core.Tween;
    private _destroyed = false;

    constructor(pos: Point, collisionData: LightCollisionData, options: LightOptions) {
        if (new.target === Light) {
            throw new Error("Light cannot be instantiated directly");
        }

        // Validate input parameters
        if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') {
            throw new Error("Invalid position: pos must be a Point with x and y number properties");
        }
        
        if (!collisionData || !Array.isArray(collisionData.segments)) {
            throw new Error("Invalid collisionData: must provide a segments array");
        }
        
        if (!options || typeof options !== 'object') {
            throw new Error("Invalid options: must be a valid LightOptions object");
        }
        
        if (options.baseRadius <= 0 || !isFinite(options.baseRadius)) {
            throw new Error("Invalid baseRadius: must be a positive finite number");
        }
        
        if (options.baseAlpha < 0 || options.baseAlpha > 1 || !isFinite(options.baseAlpha)) {
            throw new Error("Invalid baseAlpha: must be between 0 and 1");
        }
        
        if (options.numRays <= 0 || !Number.isInteger(options.numRays)) {
            throw new Error("Invalid numRays: must be a positive integer");
        }

        this.pos = pos;
        this.collisionData = collisionData;
        this.options = options;
        this.polygon = new Float32Array(options.numRays * 2);

        this.radius = (this.options.baseRadius - this.options.radiusVariance) + (Math.random() * this.options.radiusVariance * 2); // Determine a radius based on config
        this.alpha = (this.options.baseAlpha - this.options.alphaVariance) + (Math.random() * this.options.alphaVariance * 2); // Determine a alpha based on config
        this.tint = this.options.startColor;

        // Set up the light sprite
        this.sprite = SpriteUtils.createSprite({
            texture: GraphicsUtils.getRadialGradientTexture(),
            anchor: { x: 0.5, y: 0.5 },
            width: this.radius * 2 * Config.PixelsPerMeter,
            height: this.radius * 2 * Config.PixelsPerMeter,
            x: this.pos.x * Config.PixelsPerMeter,
            y: this.pos.y * Config.PixelsPerMeter,
            blendMode: 'normal',
            color: options.startColor,
        });
            
        // Set up the light mask
        this.mask = new PIXI.Graphics();
        this.sprite.mask = this.mask;
    
        // Plain object used as tween target — avoids GSAP PixiPlugin detecting Light as a DisplayObject
        this.tweenables = { radius: this.radius, alpha: this.alpha, tint: this.tint, radiusMul: 1, alphaMul: 1 };
        this.setupTweens();

        // Generated unique Id
        this.id = EntityUtils.generateRandomId("Light");

        // TODO Any additional setup / initialization
   };

   public setupTweens(): void { };

    // duration is accepted here for API compatibility with DynamicLight's override, but is not used
    // by the base class (StaticLight doesn't animate radius changes)
    public increaseBaseRadius(newRadius: number, maxRadius?: number, _duration?: number) {
        this.options.baseRadius = maxRadius !== undefined ? Math.min(newRadius, maxRadius) : newRadius;
    }

    public decreaseBaseRadius(newRadius: number, minRadius?: number, _duration?: number) {
        this.options.baseRadius = minRadius !== undefined ? Math.max(newRadius, minRadius) : newRadius;
    }
    
    // `view` (world meters) is only used by DynamicLight to skip off-screen raycasts
    public update(pos: Point | null, _view?: ViewBounds | null): void {
        // Use the sprite's current position if no updated position is given
        if (pos && (this.pos.x !== pos.x || this.pos.y != pos.y)) {
            this.pos = {...pos};
        }

        // Copy tweened values back to properties (tweenables is a plain object — avoids PixiPlugin interference)
        this.radius = this.tweenables.radius * this.tweenables.radiusMul;
        this.alpha = this.tweenables.alpha * this.tweenables.alphaMul;
        this.tint = this.tweenables.tint;

        // Update light sprite to be under where the position is
        this.sprite.width = this.radius * 2 * Config.PixelsPerMeter;
        this.sprite.height = this.radius * 2 * Config.PixelsPerMeter;
        this.sprite.x = this.pos.x * Config.PixelsPerMeter;
        this.sprite.y = this.pos.y * Config.PixelsPerMeter;
        this.sprite.tint = this.tint;
        this.sprite.alpha = this.alpha;
    }

    public render() {
        if (!this.isDirty) return;
        this.isDirty = false;

        // Assume this.pos is the light's world position in meters
        const centerX = this.pos.x * Config.PixelsPerMeter;
        const centerY = this.pos.y * Config.PixelsPerMeter;

        // Draw mask
        this.mask.clear();

        const n = this.polygonCount;
        if (n === 0) return;

        const ppm = Config.PixelsPerMeter;
        const buf = this.polygon;
        this.mask.moveTo(0, 0);
        for (let i = 0; i < n; i++) {
            this.mask.lineTo(buf[i * 2] * ppm - centerX, buf[i * 2 + 1] * ppm - centerY);
        }
        this.mask.lineTo(buf[0] * ppm - centerX, buf[1] * ppm - centerY);
        this.mask.fill();
    };

    /** Recomputes the visibility polygon into the reusable buffer. Returns the nearby segment count. */
    protected rebuildPolygon(pos: Point): number {
        const r = this.radius;
        const count = gatherNearbySegments(
            this.collisionData,
            { minX: pos.x - r, maxX: pos.x + r, minY: pos.y - r, maxY: pos.y + r },
            this.nearby
        );
        this.polygonCount = LightUtils.buildLightPolygon(
            pos.x, pos.y, this.nearby, count, this.options.numRays, r, this.polygon
        );
        this.isDirty = true;
        return count;
    }

    protected flickerAlpha(): void {
        if (this.alphaTween) {
            this.alphaTween.kill();
        }
        this.alphaTween = gsap.to(this.tweenables, {
            alpha: this.options.baseAlpha + Math.random() * this.options.alphaVariance,
            duration: this.options.flickerAlphaDuration + Math.random() * this.options.flickerAlphaDurationVariance,
            ease: 'power1.inOut',
            onComplete: () => this.flickerAlpha()
        });
    }

    protected oscillateColor(startColor: number, endColor: number): void {
        if (this.colorTween) {
            this.colorTween.kill();
        }
        this.colorTween = gsap.fromTo(this.tweenables, {
            tint: startColor,
        }, {
            duration: this.options.oscillateColorDuration + (Math.random() * this.options.oscillateColorDurationVariance),
            pixi: { tint: endColor },
            yoyo: true,
            delay: this.options.oscillateColorDelay + (Math.random() * this.options.oscillateColorDelayVariance),
            repeat: -1
        });
        this.colorTween.progress(Math.random());
    }

    /**
     * Swaps the color oscillation range at runtime. Goes through the tween on `tweenables`
     * (never tweens/mutates this Light directly) — see the GSAP + PixiPlugin note in CLAUDE.md.
     */
    public setColors(startColor: number, endColor: number): void {
        this.options.startColor = startColor;
        this.options.endColor = endColor;
        this.oscillateColor(startColor, endColor);
    }

    public setCollisionData(data: LightCollisionData) {
        this.collisionData = data;
    }

    /** True once destroy() has run (the sprite and mask are gone). */
    public get destroyed(): boolean {
        return this._destroyed;
    }

    /**
     * Fades the sprite out (it is skipped by update while `isFadingOut`) and calls `onDone` when finished.
     * Idempotent: a second call while already fading is ignored. destroy() kills the fade, so the tween can
     * never outlive the sprite it targets.
     */
    public fadeOut(duration: number, onDone: () => void): void {
        if (this._destroyed || this.isFadingOut) return;
        this.isFadingOut = true;
        this.fadeTween = gsap.to(this.sprite, {
            alpha: 0,
            duration,
            onComplete: () => {
                this.fadeTween = undefined;
                onDone();
            },
        });
    }

    /**
     * Kills every tween owned by this light, then destroys the mask and sprite. Idempotent.
     * The sprite's texture is the shared radial-gradient singleton, so it is never destroyed here.
     */
    public destroy() {
        if (this._destroyed) return;
        this._destroyed = true;

        this.colorTween?.kill();
        this.radiusTween?.kill();
        this.alphaTween?.kill();
        this.fadeTween?.kill();
        this.colorTween = this.radiusTween = this.alphaTween = this.fadeTween = undefined;
        // Backstop: anything else still targeting the proxy or the sprite (timelines included)
        gsap.killTweensOf([this.tweenables, this.sprite]);

        // Unhook the mask before destroying either side, then free both (the mask owns GPU geometry)
        this.sprite.mask = null;
        this.sprite.removeFromParent();
        this.mask.removeFromParent();
        this.sprite.destroy();
        this.mask.destroy();
    }

    public setPosition(pos: Point) {
        this.pos = {...pos};
    }

    public getPosition(): Point {
        return {...this.pos};
    }

    /** The live polygon buffer ([x, y] pairs, world meters) and its vertex count. Do not hold across frames. */
    public getPolygon(): { buffer: Float32Array; count: number } {
        return { buffer: this.polygon, count: this.polygonCount };
    }
}

export class DynamicLight extends Light {
    // Tween for changing to a new base radius
    private changeRadiusTween?: gsap.core.Tween | gsap.core.Timeline;

    // Transient stutter (radiusMul / alphaMul) from flickerSting()
    private stingTween?: gsap.core.Timeline;

    /** Segment count after AABB filter on the most recent update — used for profiling. */
    public lastNearbySegmentCount: number = 0;

    constructor(
        pos: Point,
        collisionData: LightCollisionData,
        options: LightOptions
    ) {
        super(pos, collisionData, options);
        // TODO Any additional setup / initialization
    }

    public override setupTweens() {
        this.flickerAlpha();
        //this.flickerRadius();
        this.oscillateColor(this.options.startColor, this.options.endColor);      
    }

    /** True when the last update skipped raycasting because the light was outside the view. */
    public culled: boolean = false;

    public override update(pos: Point | null = null, view: ViewBounds | null = null) {
        super.update(pos);

        // Skip the raycast entirely when the light's bounding circle misses the camera view (radius is current).
        if (view && !this.cullExempt && !isLightInView(this.pos.x, this.pos.y, this.radius, view, DynamicLight.CULL_MARGIN)) {
            this.culled = true;
            this.lastNearbySegmentCount = 0;
            this.polygonCount = 0; // never expose a stale polygon through getPolygon()
            return;
        }
        this.culled = false;
        this.lastNearbySegmentCount = this.rebuildPolygon(this.pos);
    }

    /** Meters of slack around the view so radius growth / camera motion never pops a light in late. */
    private static readonly CULL_MARGIN = 1;

    public override increaseBaseRadius(newRadius: number, maxRadius?: number, duration: number = 0.5) {
        super.increaseBaseRadius(newRadius, maxRadius, duration);
        
        // Kill any previous change tweens
        if (this.changeRadiusTween) this.changeRadiusTween.kill();

        // Tween the baseRadius property
        this.changeRadiusTween = gsap.to(this.tweenables, {
            radius: this.options.baseRadius,
            duration,
            ease: "power1.out"
        });
    }

    public override decreaseBaseRadius(newRadius: number, minRadius?: number, duration: number = 0.5) {
        super.decreaseBaseRadius(newRadius, minRadius, duration);

        // Kill any previous change tweens
        if (this.changeRadiusTween) this.changeRadiusTween.kill();

        // Tween the baseRadius property
        this.changeRadiusTween = gsap.to(this.tweenables, {
            radius: this.options.baseRadius,
            duration,
            ease: "power1.out"
        });
    }

    /**
     * Grows the base radius like increaseBaseRadius, but overshoots the new target by `overshoot` (fraction)
     * and eases back. One timeline on tweenables.radius, in the same slot as the plain radius change, so a
     * second pickup kills it and re-tweens from the current value toward the (explicit) target — no drift.
     */
    public pulseBaseRadius(newRadius: number, maxRadius: number | undefined, overshoot: number, riseDuration: number, settleDuration: number) {
        super.increaseBaseRadius(newRadius, maxRadius);
        this.changeRadiusTween?.kill();

        const target = this.options.baseRadius;
        this.changeRadiusTween = gsap.timeline()
            .to(this.tweenables, { radius: target * (1 + overshoot), duration: riseDuration, ease: 'power2.out' })
            .to(this.tweenables, { radius: target, duration: settleDuration, ease: 'power2.inOut' });
    }

    /**
     * Brief radius/alpha stutter (dip, recover, smaller dip, settle) via the radiusMul / alphaMul multipliers.
     * Retriggering restarts it from neutral instead of stacking.
     */
    public flickerSting(radiusDip: number, alphaDip: number, duration: number) {
        this.stingTween?.kill();
        const t = this.tweenables;
        t.radiusMul = 1;
        t.alphaMul = 1;

        const partial = (dip: number, k: number) => 1 - (1 - dip) * k;
        this.stingTween = gsap.timeline({ onComplete: () => { t.radiusMul = 1; t.alphaMul = 1; } })
            .to(t, { radiusMul: radiusDip, alphaMul: alphaDip, duration: duration * 0.2, ease: 'power2.out' })
            .to(t, { radiusMul: 1, alphaMul: 1, duration: duration * 0.2, ease: 'power1.in' })
            .to(t, { radiusMul: partial(radiusDip, 0.5), alphaMul: partial(alphaDip, 0.5), duration: duration * 0.2, ease: 'power2.out' })
            .to(t, { radiusMul: 1, alphaMul: 1, duration: duration * 0.4, ease: 'sine.out' });
    }

    public override destroy() {
        this.changeRadiusTween?.kill();
        this.stingTween?.kill();
        this.changeRadiusTween = this.stingTween = undefined;
        super.destroy();
    }

    // TODO Put in some other Light-related file / class
    private flickerRadius() {
        // Kill any previous tweens
        if (this.radiusTween) {
            this.radiusTween.kill();
        }

        this.radiusTween = gsap.to(this.tweenables, {
            radius: this.options.baseRadius + Math.random() * this.options.radiusVariance,
            duration: 1.5 + Math.random() * 0.5,
            ease: 'power1.inOut',
            onComplete: () => this.flickerRadius()
        });
    }

}

export class StaticLight extends Light {
     // This is needed to keep track of the position in case it itself hasn't changed but radius or collision data has, 
    // which would be used to invalidate and regenerate the light points
    private lastPos: Point;
   
    constructor(pos: Point, collisionData: LightCollisionData, options: LightOptions) {
        super(pos, collisionData, options);

        // Set up values we assume will RARELY change
        this.lastPos = pos;

        // Compute the light points that should rarely change
        this.computePolygon(pos);
    }

    // Compute the light polygon only once, or if forced
    private computePolygon(pos: Point) {
        this.rebuildPolygon(pos);
    }

    public override update(pos: Point | null = null) {
        super.update(pos);
    }

    // Optionally, allow manual recomputation if needed
    public recomputePolygon(pos?: Point, collisionData?: LightCollisionData, radius?: number) {
        // Update sprite position if new position is provided
        if (pos) {
            this.pos = {...pos };
            this.lastPos = { ...pos };
            this.sprite.x = pos.x * Config.PixelsPerMeter;
            this.sprite.y = pos.y * Config.PixelsPerMeter;
        }

        // If collision data of the world has changed, update it
        if (collisionData) {
            this.collisionData = collisionData;
        }

        // If radius has changed, adjust the sprite
        if (radius !== undefined) {
            this.radius = radius;
            this.sprite.width = this.radius * 2 * Config.PixelsPerMeter;
            this.sprite.height = this.radius * 2 * Config.PixelsPerMeter;
        }
        
        // Compute the light points once again
        this.computePolygon(this.lastPos);
    }

    public override setupTweens() {
        this.flickerAlpha();
        this.oscillateColor(this.options.startColor, this.options.endColor);      
    }

}