import * as PIXI from 'pixi.js';
import gsap from 'gsap';
import { SpriteUtils } from '../utils/SpriteUtils';
import { Config } from '../config/Config';
import { GraphicsUtils } from '../utils/GraphicsUtils';
import {
    buildExactLightPolygon, buildLightPolygon, lightFanIndices, lightPolygonCapacity, MAX_CORNER_RAYS, writeLightFanPositions,
} from '../utils/LightPolygon';
import { Point, Segment } from '../utils/types';
import { LightCollisionData, gatherNearbySegments } from '../utils/SpatialGrid';
import { ViewBounds, isLightInView, samePolygonPose } from './LightCulling';
import { EntityUtils } from '../utils/EntityUtils';
import { scaleDrawnRadius } from './LightHealth';

export interface LightOptions {
    baseRadius: number;
    startColor: number;
    endColor: number;
    radiusVariance: number;
    baseAlpha: number;
    alphaVariance: number;
    numRays: number;

    flickerAlphaDuration: number;
    flickerAlphaDurationVariance: number;
    oscillateColorDuration: number;
    oscillateColorDurationVariance: number;
    oscillateColorDelay: number;
    oscillateColorDelayVariance: number;
}

/**
 * Base Light class (abstract: use DynamicLight or StaticLight). Options are not validated at runtime:
 * `EntityLook.parseEntityLook` checks every entity look's light, and `configInvariants.test.ts` pins them.
 */
export abstract class Light {
    /**
     * True if this light is currently fading out and should not be updated or rendered.
     */
    public isFadingOut: boolean = false;
    public sprite: PIXI.Sprite;
    /** Stencil mask: the visibility polygon as a triangle fan around the light (`lightFanIndices`). */
    public mask: PIXI.Mesh<PIXI.MeshGeometry, PIXI.Shader>;
    protected pos: Point;
    public id: string = "";
    protected collisionData: LightCollisionData;
    /** Radial vertex fan [x0, y0, x1, y1, ...] in world meters; one reusable buffer per light. */
    protected polygon: Float32Array;
    protected polygonCount: number = 0;
    /** Scratch for the corner-ray angles (`buildExactLightPolygon`). */
    private readonly cornerScratch = new Float64Array(MAX_CORNER_RAYS);
    /**
     * Exact shadow edges (rays at wall corners, `buildExactLightPolygon`) for every light; false casts the fixed rays
     * only, as before (the `?debug` Shadows A/B). World sets it from the debug flags; a change rebuilds every polygon.
     */
    static exactShadows = true;
    /** Which way the current polygon was cast (a change of `exactShadows` makes it stale). */
    protected builtExact = true;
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
    protected alphaTween?: gsap.core.Tween;
    // radiusMul / alphaMul are transient multiplier channels (default 1) for one-off effects like the sting
    // flicker, so they never fight the base radius or the endless alpha flicker loop.
    protected tweenables: { radius: number; tint: number; alpha: number; radiusMul: number; alphaMul: number; radiusScale: number };

    // Low-light guttering (`setGutter`): per-frame multipliers, not tweened, so they never fight the channels above
    private gutterRadiusMul = 1;
    private gutterAlphaMul = 1;

    // Set to true whenever the polygon buffer changes; render() skips the polygon redraw when false
    protected isDirty: boolean = true;

    // Gentle-removal fade (LightManager.gentlyRemoveLight). Owned here so destroy() always kills it.
    private fadeTween?: gsap.core.Tween;
    // Torch micro-life (#154): the radius breathing loop
    private breathTween?: gsap.core.Tween;
    private _destroyed = false;

    constructor(pos: Point, collisionData: LightCollisionData, options: LightOptions) {
        this.pos = pos;
        this.collisionData = collisionData;
        this.options = options;
        this.polygon = new Float32Array(lightPolygonCapacity(options.numRays) * 2);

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
        // A mesh, not a Graphics fill: the fan needs no triangulation, and only its positions change per frame.
        // Never batched: a batched mesh whose buffers change makes PIXI rebuild its container's whole draw list,
        // and a stencil mask is its own draw call either way (#93).
        const slots = lightPolygonCapacity(options.numRays);
        const fanPositions = new Float32Array((slots + 1) * 2);
        this.mask = new PIXI.Mesh({
            geometry: new PIXI.MeshGeometry({
                positions: fanPositions,
                uvs: new Float32Array(fanPositions.length),
                indices: lightFanIndices(slots),
                shrinkBuffersToFit: true,
            }),
            texture: PIXI.Texture.WHITE,
        });
        this.mask.geometry.batchMode = 'no-batch';
        this.sprite.mask = this.mask;
    
        // Plain object used as tween target — avoids GSAP PixiPlugin detecting Light as a DisplayObject
        this.tweenables = { radius: this.radius, alpha: this.alpha, tint: this.tint, radiusMul: 1, alphaMul: 1, radiusScale: 1 };
        // Every light flickers and oscillates. Only base fields are touched here: subclass fields are not
        // initialised until super() returns (useDefineForClassFields).
        this.flickerAlpha();
        this.oscillateColor(this.options.startColor, this.options.endColor);

        // Generated unique Id
        this.id = EntityUtils.generateRandomId("Light");
    }

    // duration is accepted here for API compatibility with DynamicLight's override, but is not used
    // by the base class (StaticLight doesn't animate radius changes)
    public increaseBaseRadius(newRadius: number, maxRadius?: number, _duration?: number) {
        this.options.baseRadius = maxRadius !== undefined ? Math.min(newRadius, maxRadius) : newRadius;
    }

    public decreaseBaseRadius(newRadius: number, minRadius?: number, _duration?: number) {
        // Never below 0: the player's light is their health and a hit can put it out, but never past out
        this.options.baseRadius = Math.max(newRadius, minRadius ?? 0, 0);
    }
    
    // `view` (world meters) is only used by DynamicLight to skip off-screen raycasts
    public update(pos: Point | null, _view?: ViewBounds | null): void {
        // Use the sprite's current position if no updated position is given
        if (pos && (this.pos.x !== pos.x || this.pos.y != pos.y)) {
            this.pos = {...pos};
        }

        // Copy tweened values back to properties (tweenables is a plain object — avoids PixiPlugin interference)
        // Never negative: a negative radius flips the visibility polygon (walls ignored) and mirrors the sprite
        this.radius = Math.max(0, this.tweenables.radius * this.tweenables.radiusMul * this.tweenables.radiusScale * this.gutterRadiusMul);
        this.alpha = this.tweenables.alpha * this.tweenables.alphaMul * this.gutterAlphaMul;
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

        // Write the mask fan's positions in place (pixels relative to the light; the mask sits at its centre)
        const positions = this.mask.geometry.positions;
        writeLightFanPositions(this.polygon, this.polygonCount, this.pos.x, this.pos.y, Config.PixelsPerMeter, positions);
        this.mask.geometry.getBuffer('aPosition').update();
    };

    /** Recomputes the visibility polygon into the reusable buffer. Returns the nearby segment count. */
    protected rebuildPolygon(pos: Point): number {
        const r = this.radius;
        const count = gatherNearbySegments(
            this.collisionData,
            { minX: pos.x - r, maxX: pos.x + r, minY: pos.y - r, maxY: pos.y + r },
            this.nearby
        );
        this.builtExact = Light.exactShadows;
        this.polygonCount = this.builtExact
            ? buildExactLightPolygon(pos.x, pos.y, this.nearby, count, this.options.numRays, r, this.polygon, this.cornerScratch, this.collisionData.next)
            : buildLightPolygon(pos.x, pos.y, this.nearby, count, this.options.numRays, r, this.polygon);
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

    /**
     * Restyles a live light (the Ascendant look, #207): new colours, alpha and flicker / colour timings, restarting
     * both loops so they take effect now. The radius and rays are left alone (the player light's radius is its health).
     */
    public restyle(style: Omit<LightOptions, 'baseRadius' | 'radiusVariance' | 'numRays'>): void {
        Object.assign(this.options, style);
        this.flickerAlpha();
        this.oscillateColor(style.startColor, style.endColor);
    }

    /**
     * Eases a lasting scale on the drawn radius to `scale` (the Ascendant light, #207), on its own channel: the base
     * radius (the player's health), the sting stutter and the guttering all keep working under it.
     */
    public scaleRadiusTo(scale: number, duration: number): void {
        gsap.to(this.tweenables, { radiusScale: scale, duration, ease: 'power2.out', overwrite: 'auto' });
    }

    /**
     * Organic flicker (#154, JUICE-8): the radius breathes down by up to `depth` (fraction) and back, each swell its
     * own random depth and length between `minDuration` and `maxDuration` seconds, so no two torches move together.
     * Uses the `radiusMul` channel, which only the player light's sting stutter uses otherwise. Only ever below 1: a
     * static light's polygon was cast at its full radius.
     */
    public breatheRadius(depth: number, minDuration: number, maxDuration: number): void {
        this.breathTween?.kill();
        this.breathTween = gsap.to(this.tweenables, {
            radiusMul: 1 - Math.random() * depth,
            duration: minDuration + Math.random() * (maxDuration - minDuration),
            ease: 'sine.inOut',
            onComplete: () => this.breatheRadius(depth, minDuration, maxDuration),
        });
    }

    /** Low-light guttering (pure `LowLight`): radius / alpha multipliers applied from the next `update()` on. */
    public setGutter(radiusMul: number, alphaMul: number): void {
        this.gutterRadiusMul = radiusMul;
        this.gutterAlphaMul = alphaMul;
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
        this.alphaTween?.kill();
        this.fadeTween?.kill();
        this.breathTween?.kill();
        this.colorTween = this.alphaTween = this.fadeTween = this.breathTween = undefined;
        // Backstop: anything else still targeting the proxy or the sprite (timelines included)
        gsap.killTweensOf([this.tweenables, this.sprite]);

        // Unhook the mask before destroying either side, then free both (the mask owns GPU geometry)
        this.sprite.mask = null;
        this.sprite.removeFromParent();
        this.mask.removeFromParent();
        this.sprite.destroy();
        // Mesh.destroy() leaves its geometry (and the GPU buffers behind it) alone; the shared WHITE texture stays
        const fan = this.mask.geometry;
        this.mask.destroy();
        fan.destroy();
    }

    public setPosition(pos: Point) {
        this.pos = {...pos};
    }

    /**
     * The light's position (world meters). Not a copy: `pos` is only ever replaced, never written in place, so the
     * returned object is a snapshot that never changes under the caller (PERF-8). Do not mutate it.
     */
    public getPosition(): Readonly<Point> {
        return this.pos;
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

    /** True when the last update skipped raycasting because the light was outside the view. */
    public culled: boolean = false;

    /** Pose the current polygon was built for (`hasPolygon` false: none, e.g. after a cull emptied it). */
    private builtX = 0;
    private builtY = 0;
    private builtRadius = 0;
    private hasPolygon = false;

    /** True when the last update kept the previous polygon (pose unchanged since it was built). */
    public reusedPolygon = false;

    public override update(pos: Point | null = null, view: ViewBounds | null = null) {
        super.update(pos);

        // Skip the raycast entirely when the light's bounding circle misses the camera view (radius is current).
        if (view && !this.cullExempt && !isLightInView(this.pos.x, this.pos.y, this.radius, view, DynamicLight.CULL_MARGIN)) {
            this.culled = true;
            this.lastNearbySegmentCount = 0;
            this.polygonCount = 0; // never expose a stale polygon through getPolygon()
            this.hasPolygon = false;
            this.reusedPolygon = false;
            return;
        }
        this.culled = false;
        // PERF-7: the walls a light sees are static for the level (light collision is the contour only), so an
        // unchanged position and radius give the same polygon. Keep it, and the mask upload behind isDirty.
        if (this.hasPolygon && this.builtExact === Light.exactShadows
            && samePolygonPose(this.builtX, this.builtY, this.builtRadius, this.pos.x, this.pos.y, this.radius)) {
            this.reusedPolygon = true;
            return;
        }
        this.reusedPolygon = false;
        this.lastNearbySegmentCount = this.rebuildPolygon(this.pos);
        this.builtX = this.pos.x;
        this.builtY = this.pos.y;
        this.builtRadius = this.radius;
        this.hasPolygon = true;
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
     * Light as health: lowers the base radius to `after` (the faded `PlayerHealth.radius`) and scales the drawn radius
     * by the same ratio, so spawn jitter shrinks with it and both reach 0 together (`LightHealth`). No tween: while a
     * hit or torch tween runs in `changeRadiusTween`, GSAP sets the drawn radius each tick and its target is a few
     * hundredths of a meter above the faded base, a gap the ratio then carries down to 0. Allocation-free.
     */
    public fadeBaseRadiusTo(after: number) {
        const before = this.options.baseRadius;
        if (!(after < before)) return;
        this.options.baseRadius = after;
        this.tweenables.radius = scaleDrawnRadius(this.tweenables.radius, before, after);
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

}

export class StaticLight extends Light {
    constructor(pos: Point, collisionData: LightCollisionData, options: LightOptions) {
        super(pos, collisionData, options);

        // Compute the light points once; they only change if the polygon is explicitly rebuilt
        this.rebuildPolygon(pos);
    }
}
