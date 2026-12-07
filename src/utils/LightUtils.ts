import * as PIXI from "pixi.js";
import { Config } from "../config/Config";
import { Light } from "../light/Light";

/** PIXI side of light rendering. The pure polygon math lives in LightPolygon. */
export class LightUtils {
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
        if (LightUtils.prepareLight(light, cameraOffset, screenBounds)) {
            container.addChild(light.sprite);
            container.addChild(light.mask);
        }
    }

    /**
     * Places an on-screen light's sprite and mask at its screen position and redraws its mask; hides an off-screen
     * one. Returns whether it is on screen. Adds nothing to any container (`LightRenderPipeline` keeps normal play's
     * lights attached across frames, so the lightmap's draw list is rebuilt only when the on-screen set changes).
     */
    static prepareLight(
        light: Light,
        cameraOffset: { x: number; y: number },
        screenBounds: { left: number; top: number; right: number; bottom: number }
    ): boolean {
        if (!light) return false;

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
            return true;
        }
        light.sprite.visible = false;
        light.mask.visible = false;
        return false;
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