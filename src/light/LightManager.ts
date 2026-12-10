import { Light, DynamicLight } from './Light';
import type { ViewBounds } from './LightCulling';

export interface LightUpdateStats {
    activeLightCount: number;
    /** DynamicLights whose raycast was skipped this frame (outside the camera view). */
    culledLightCount: number;
    /** Mean segments seen per DynamicLight after AABB filter. */
    avgSegmentsPerLight: number;
    /** Max segments seen by any single DynamicLight after AABB filter. */
    maxSegmentsPerLight: number;
    /** Sum of (numRays × nearbySegments) across all DynamicLights — actual intersection test count. */
    totalRaySegmentTests: number;
    /** In-view DynamicLights that kept last frame's polygon (unchanged pose, PERF-7): no raycast, no mask upload. */
    reusedPolygonCount: number;
}

export type LightId = string;

export class LightManager {
    /**
     * Lights queued for removal after fade-out. Process after update/render.
     */
    private pendingRemove: Set<LightId> = new Set();
    private static _instance: LightManager | null = null;
    private lights: Map<LightId, Light> = new Map();
    /** `getAllLights()`'s array, rebuilt only after an add / remove (PERF-8 / ARCH-10: no per-frame `Array.from`). */
    private lightList: Light[] = [];
    private listStale = false;
    private lastUpdateStats: LightUpdateStats = {
        activeLightCount: 0,
        culledLightCount: 0,
        avgSegmentsPerLight: 0,
        maxSegmentsPerLight: 0,
        totalRaySegmentTests: 0,
        reusedPolygonCount: 0,
    };

    private constructor() {}

    public static get instance(): LightManager {
        if (!LightManager._instance) {
            LightManager._instance = new LightManager();
        }
        return LightManager._instance;
    }

    /**
     * Add a single light.
     */
    addLight(light: Light): void {
        this.lights.set(light.id, light);
        this.listStale = true;
    }

    /**
     * Remove a light by reference or ID, with a fade-out tween.
     */
    gentlyRemoveLight(lightOrId: Light | LightId) {
        const light = typeof lightOrId === 'string' ? this.lights.get(lightOrId) : lightOrId;
        if (light) {
            this.fadeOutAndRemoveLight(light);
        }
    }

    removeLight(lightOrId: Light | LightId) {
        const light = typeof lightOrId === 'string' ? this.lights.get(lightOrId) : lightOrId;
        if (light) {
            // Destroy and remove right away (destroy() also kills a fade in progress)
            light.destroy();
            this.lights.delete(light.id);
            this.pendingRemove.delete(light.id);
            this.listStale = true;
        }
    }

    /**
     * Fades out a light, queues for removal after update/render. Do not destroy immediately.
     * The fade tween is owned by the Light (Light.fadeOut), so destroying the light at any point
     * (removeLight, removeAllLights on a level exit) kills it. Repeat calls while fading are ignored.
     */
    private fadeOutAndRemoveLight(light: Light, fadeDuration: number = 1) {
        const id = light.id;
        if (!id || light.destroyed) return;
        light.fadeOut(fadeDuration, () => {
            // Only queue it if this light is still the registered one (not already removed)
            if (this.lights.get(id) === light) this.pendingRemove.add(id);
        });
    }

    // At the end of update/render (or at the start of the next frame)
    public processPendingRemovals() {
        for (const id of this.pendingRemove) {
            const light = this.lights.get(id);
            if (light) {
                this.lights.delete(id);
                light.destroy();
                this.listStale = true;
            }
        }
        this.pendingRemove.clear();
    }

    /**
     * Destroy then remove all lights, including any mid-fade (their fade tweens are killed with them).
     */
    removeAllLights() {
        for (const light of this.lights.values()) {
            light.destroy();
        }

        this.lights.clear();
        this.pendingRemove.clear();
        this.listStale = true;
    }

    /** Number of registered lights (dev leak check). */
    getLightCount(): number {
        return this.lights.size;
    }

    /** `view`: visible world rectangle in meters; DynamicLights outside it skip raycasting. Omit to raycast all. */
    update(view: ViewBounds | null = null) {
        let dynamicCount = 0;
        let culledCount = 0;
        let totalSegments = 0;
        let maxSegments = 0;
        let totalTests = 0;
        let reusedCount = 0;

        for (const light of this.lights.values()) {
            if (!light.isFadingOut) {
                if (light instanceof DynamicLight) {
                    light.update(null, view);
                    if (light.culled) { culledCount++; continue; }
                    dynamicCount++;
                    const segs = light.lastNearbySegmentCount;
                    totalSegments += segs;
                    if (segs > maxSegments) maxSegments = segs;
                    if (light.reusedPolygon) reusedCount++;
                    else totalTests += light.options.numRays * segs;
                } else {
                    light.update(null);
                }
            }
        }

        this.lastUpdateStats = {
            activeLightCount: this.lights.size,
            culledLightCount: culledCount,
            avgSegmentsPerLight: dynamicCount > 0 ? totalSegments / dynamicCount : 0,
            maxSegmentsPerLight: maxSegments,
            totalRaySegmentTests: totalTests,
            reusedPolygonCount: reusedCount,
        };
    }

    getUpdateStats(): LightUpdateStats {
        return this.lastUpdateStats;
    }

    /** Every registered light, in insertion order. A shared array, valid until the next add / remove: do not keep or mutate it. */
    getAllLights(): readonly Light[] {
        if (this.listStale) {
            this.lightList.length = 0;
            for (const light of this.lights.values()) this.lightList.push(light);
            this.listStale = false;
        }
        return this.lightList;
    }
}
