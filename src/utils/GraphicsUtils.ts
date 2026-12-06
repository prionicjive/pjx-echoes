import * as PIXI from 'pixi.js';
import { HardcoreConfig } from '../config/HardcoreConfig.ts';
import { LIGHT_GRADIENT_PEAK, visibilityEraserStops } from '../core/HardcoreMask.ts';

export class GraphicsUtils {
    static gradientLightTexture: PIXI.Texture;

    static getRadialGradientTexture(): PIXI.Texture {
        if (this.gradientLightTexture) {
            return this.gradientLightTexture;
        }

        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
    
        if (!ctx) {
            return new PIXI.Texture();
        }

        const gradient = ctx.createRadialGradient(
            size / 2, size / 2, 0,
            size / 2, size / 2, size / 2
        );
    
        gradient.addColorStop(0, `rgba(255, 255, 255, ${LIGHT_GRADIENT_PEAK})`); // 0.6: Hardcore Mode normalises by it
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
    
        this.gradientLightTexture = PIXI.Texture.from(canvas);
        return this.gradientLightTexture;
    }

    private static visibilityEraserTexture: PIXI.Texture | null = null;

    /**
     * Hardcore Mode's light-visibility eraser (`LightRenderPipeline`, drawn with the `'erase'` blend mode) over a
     * disc the size of the player light: alpha 0 out to 60% of the radius, then rising to 1 just inside it along the
     * entity mask's curve (`HardcoreMask.visibilityEraserStops` / `lightVisibility`, from `Config.Hardcore`), and 1
     * in the corners outside the disc. Built once and kept for the page, like the light gradient.
     */
    static getLightVisibilityEraserTexture(): PIXI.Texture {
        if (this.visibilityEraserTexture) return this.visibilityEraserTexture;

        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return PIXI.Texture.EMPTY; // erases nothing

        const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        // The last stop (offset 1, alpha 1) also fills beyond the radius
        for (const [offset, alpha] of visibilityEraserStops(HardcoreConfig.maskFadeStart, HardcoreConfig.maskFadeEnd)) {
            gradient.addColorStop(offset, `rgba(255, 255, 255, ${alpha})`);
        }
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);

        this.visibilityEraserTexture = PIXI.Texture.from(canvas);
        return this.visibilityEraserTexture;
    }
}
