import * as PIXI from "pixi.js";
import { Config } from "../config/Config";
import { Light } from "../light/Light";
import { Segment } from "../utils/types";

export class LightUtils {
    private static rayTables = new Map<number, Float64Array>();

    /** Cached [cos0, sin0, cos1, sin1, ...] for numRays evenly spaced angles starting at 0. */
    static getRayDirections(numRays: number): Float64Array {
        let table = LightUtils.rayTables.get(numRays);
        if (!table) {
            table = new Float64Array(numRays * 2);
            for (let i = 0; i < numRays; i++) {
                const angle = (i / numRays) * Math.PI * 2;
                table[i * 2] = Math.cos(angle);
                table[i * 2 + 1] = Math.sin(angle);
            }
            LightUtils.rayTables.set(numRays, table);
        }
        return table;
    }

    /**
     * Builds the visibility polygon ("light cone") around an origin as a radial vertex fan: one vertex per
     * fixed-angle ray, in ascending angle order, written to `out` as [x0, y0, x1, y1, ...] (world meters).
     * Allocation-free: only the first `segCount` entries of `segments` are tested (a reusable scratch array).
     *
     * @returns the vertex count (= numRays). `out` must hold at least numRays * 2 floats.
     */
    static buildLightPolygon(
        ox: number,
        oy: number,
        segments: Segment[],
        segCount: number,
        numRays: number,
        lightRadius: number,
        out: Float32Array
    ): number {
        const dirs = LightUtils.getRayDirections(numRays);
        for (let i = 0; i < numRays; i++) {
            const dx = dirs[i * 2];
            const dy = dirs[i * 2 + 1];
            let closest = lightRadius;
            for (let s = 0; s < segCount; s++) {
                // Inlined CollisionUtils.raySegmentT (same math): the hot loop is ~1.7x faster without the call boundary.
                // Parity with raySegmentT is pinned in LightUtils.test.ts.
                const seg = segments[s];
                const ax = seg.a.x, ay = seg.a.y;
                const sx = seg.b.x - ax, sy = seg.b.y - ay;
                const cross = dx * sy - dy * sx;
                if (cross * cross < 1e-20 * (sx * sx + sy * sy)) continue; // parallel or degenerate
                const inv = 1 / cross;
                const t = ((ax - ox) * sy - (ay - oy) * sx) * inv;
                if (!(t > 0 && t < closest)) continue;
                const u = ((ax - ox) * dy - (ay - oy) * dx) * inv;
                if (u >= 0 && u <= 1) closest = t;
            }
            out[i * 2] = ox + dx * closest;
            out[i * 2 + 1] = oy + dy * closest;
        }
        return numRays;
    }

    // Take in an array of lights and render them all at once
    static renderLightsBatch(
        lights: Light[],
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number },
        container: PIXI.Container
    ) {
        for (const light of lights) {
            LightUtils.renderLight(light, cameraOffset, screenBounds, container);
        }
    }

    static renderLight(
        light: Light,
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number },
        container: PIXI.Container
    ) {
        if (!light) return;

        if (LightUtils.isLightOnScreen(light, screenBounds.left, screenBounds.top, screenBounds.right, screenBounds.bottom)) {
            light.sprite.visible = true;
            light.mask.visible = true;

            const pos = light.getPosition();
            const screenX = (pos.x * Config.PixelsPerMeter) - cameraOffset.x;
            const screenY = (pos.y * Config.PixelsPerMeter) - cameraOffset.y;
    
            light.sprite.x = screenX;
            light.sprite.y = screenY;
            light.mask.x = screenX;
            light.mask.y = screenY;
    
            light.render();
    
            container.addChild(light.sprite);
            container.addChild(light.mask);
        } else {
            light.sprite.visible = false;
            light.mask.visible = false;
        }
    }

    /**
     * True if the light's bounding box overlaps the visible area. Bounds are WORLD pixels (camera offset ..
     * offset + viewport / zoom), so the test uses the light's world position, never `sprite.x/y`: renderLight
     * moves the sprite to screen pixels, and a fading light skips Light.update() (which would put it back in
     * world pixels), so its sprite would be tested in the wrong space and hidden far from the cave origin.
     */
    static isLightOnScreen(light: Light, screenLeft: number, screenTop: number, screenRight: number, screenBottom: number): boolean {
        if (!light.sprite) return false;

        const pos = light.getPosition();
        const x = pos.x * Config.PixelsPerMeter;
        const y = pos.y * Config.PixelsPerMeter;
        const r = light.radius * Config.PixelsPerMeter; // radius is in meters
    
        return (
            x + r > screenLeft &&
            x - r < screenRight &&
            y + r > screenTop &&
            y - r < screenBottom
        );
    }
}