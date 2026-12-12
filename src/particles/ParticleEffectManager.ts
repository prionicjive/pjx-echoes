import * as PIXI from 'pixi.js';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import { ParticleEffect } from './ParticleEffect';
import { ParticleEffectType } from './types';
import { circleInView, type ViewRect } from './ParticleCulling';

/** Grows the view for culling (world px), so an effect is drawn a little before it scrolls in and flips rarely. */
const CULL_MARGIN_PX = 48;

export class ParticleEffectManager {
    private static _instance: ParticleEffectManager;
    private static readonly MAX_POOL_SIZE = 20;
    private effectPools: Map<ParticleEffectType, ParticleEffect[]> = new Map();
    private activeEffects: Set<ParticleEffect> = new Set();
    // Effects owned by the pools (vs. entity-owned effects); used to recycle rather than destroy them on teardown
    private pooled: Set<ParticleEffect> = new Set();
    private warnedFull: Set<ParticleEffectType> = new Set();

    // Singleton accessor
    static get instance(): ParticleEffectManager {
        if (!ParticleEffectManager._instance) {
            ParticleEffectManager._instance = new ParticleEffectManager();
        }
        return ParticleEffectManager._instance;
    }

    private constructor() {}

    /** Add a single effect to the master list */
    addEffect(effect: ParticleEffect) {
        this.activeEffects.add(effect);

        // Listen for when all particles are dead
        effect.onEmpty(() => {
            effect.destroy();
            this.activeEffects.delete(effect);
        });
    }

    /** Active (playing or entity-owned) and pooled effect counts, for the dev leak check. */
    getDebugCounts(): { active: number; pooled: number } {
        return { active: this.activeEffects.size, pooled: this.pooled.size };
    }

    /**
     * Particle sprites alive vs preallocated across every pooled and entity-owned effect (`?debug` overlay).
     * Walks the registries, so call it at a low rate only.
     */
    getParticleCounts(): { alive: number; capacity: number } {
        let alive = 0;
        let capacity = 0;
        for (const effect of this.pooled) {
            alive += effect.aliveParticleCount;
            capacity += effect.particleCapacity;
        }
        for (const effect of this.activeEffects) {
            if (this.pooled.has(effect)) continue; // already counted above
            alive += effect.aliveParticleCount;
            capacity += effect.particleCapacity;
        }
        return { alive, capacity };
    }

    /** Remove an effect, destroy it, and remove from master list */
    removeEffect(effect: ParticleEffect) {
        if (this.activeEffects.has(effect)) {
            effect.destroy();
            this.activeEffects.delete(effect);
        }
    }

    /** Remove all effects, one by one */
    removeAllEffects() {
        for (const effect of this.activeEffects) {
            // Pooled one-shot bursts are recycled so a mid-effect level exit can't permanently eat pool slots
            if (this.pooled.has(effect)) this.returnToPool(effect);
            else this.removeEffect(effect);
        }
        this.activeEffects.clear();
    }

    /**
     * Gently remove an effect - stop emission and let the manager handle the cleanup via onEmpty() as defined when the effect was originally added
     */
    gentlyRemoveEffect(effect: ParticleEffect) {
        if (!this.activeEffects.has(effect)) return;
        
        // Tell the effect to stop emitting new particles
        effect.stopEmission();
    }

    private getFromPool(type: ParticleEffectType): ParticleEffect | null {
        if (!this.effectPools.has(type)) {
            this.effectPools.set(type, []);
        }

        const pool = this.effectPools.get(type)!;
        const idle = pool.find(e => !e.isPlaying());
        if (idle) return idle;

        const cap = ParticleEffectsConfig[type].maxPoolSize ?? ParticleEffectManager.MAX_POOL_SIZE;
        if (pool.length >= cap) {
            // Warn once per type: bursts can be requested in bulk and shouldn't spam the console
            if (!this.warnedFull.has(type)) {
                this.warnedFull.add(type);
                console.warn(`[ParticleEffectManager] Pool for "${type}" is full (${cap}). Effect skipped.`);
            }
            return null;
        }

        const effect = new ParticleEffect(ParticleEffectsConfig[type]);
        pool.push(effect);
        this.pooled.add(effect);
        return effect;
    }

    private returnToPool(effect: ParticleEffect) {
        // Stop the effect
        effect.stop();

        // Clear the callback
        effect.onEmpty(undefined); 
        
        // Remove from the active effects set
        this.activeEffects.delete(effect);

        // Important: Don't destroy the effect or its container
        // Just hide it and clear any callbacks
        effect.container.visible = false;
        effect.container.renderable = true; // A culled effect comes back drawable

        // Clear the container's position/rotation/scale
        effect.container.position.set(0, 0);
        effect.container.rotation = 0;
        effect.container.scale.set(1, 1);
    
        // The effect's particles are still in memory but marked as not alive
        // They'll be reused when the effect is played again
    }

    playEffect(container: PIXI.Container, type: ParticleEffectType, position: {x: number, y: number}, duration?: number): ParticleEffect | null {
        const effect = this.getFromPool(type);
        if (!effect) return null;

        effect.container.visible = true;
        effect.setPosition(position.x, position.y);

        if (duration !== undefined) {
            effect.duration = duration;
        }

        if (effect.container.parent !== container) {
            container.addChild(effect.container);
        }

        this.activeEffects.add(effect);

        effect.onEmpty(() => {
            this.returnToPool(effect);
        });

        effect.play();

        return effect;
    }

    /**
     * Plays a one-shot burst (an effect type configured with `burstCount`) at a position in the
     * container's local pixel space. `tint` overrides the preset colors for this play only; the template is
     * rebuilt from config on every call so a previous tint can never leak into the next burst. `emitAngle` (degrees,
     * counter-clockwise on screen from +x) aims this play only; left out, the file's angle is used.
     */
    playBurst(
        container: PIXI.Container, type: ParticleEffectType, position: {x: number, y: number}, tint?: number, emitAngle?: number,
    ): ParticleEffect | null {
        const effect = this.getFromPool(type);
        if (!effect) return null;
        effect.setEmitAngle(emitAngle ?? ParticleEffectsConfig[type].emitAngle);

        const base = ParticleEffectsConfig[type].particleOptions;
        effect.template = tint === undefined
            ? { ...base }
            : { ...base, tint: undefined, startTint: new PIXI.Color(tint), endTint: new PIXI.Color(tint) }; // a flat tint beats a tint curve

        return this.playEffect(container, type, position);
    }

    /**
     * Steps every active effect. With a `view` (the camera's visible world rect, #149), an effect whose particles
     * cannot reach it is not drawn (`container.renderable`, never detached, so PIXI's draw list only changes when an
     * effect crosses the edge), and a static off-screen emitter is not even stepped.
     */
    update(deltaTime: number, view?: ViewRect) {
        let culled = 0;
        for (const effect of this.activeEffects) {
            if (view) {
                const inView = circleInView(effect.x, effect.y, effect.reach, view, CULL_MARGIN_PX);
                if (effect.container.renderable !== inView) effect.container.renderable = inView;
                if (!inView) {
                    culled++;
                    if (effect.isStaticEmitter()) continue;
                }
            }
            effect.update(deltaTime);
        }
        this.culledLastFrame = culled;
    }

    /** Effects not drawn last frame (`?debug` overlay). */
    culledLastFrame = 0;
}