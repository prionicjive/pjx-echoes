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
    
        gradient.addColorStop(0, `rgba(255, 255, 255, ${LIGHT_GRADIENT_PEAK})`); // 0.6: masked play normalises by it
        gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);
    
        this.gradientLightTexture = PIXI.Texture.from(canvas);
        return this.gradientLightTexture;
    }

    /** The two eraser curves (`HardcoreMask.lightVisibility`): index 0 the default, 1 the `full` one (`?debug` Others). */
    private static readonly visibilityEraserTextures: [PIXI.Texture | null, PIXI.Texture | null] = [null, null];

    /**
     * Masked play's light-visibility eraser (`LightRenderPipeline`, drawn with the `'erase'` blend mode) over a
     * disc the size of the player light: alpha 1 - `lightVisibility` (`HardcoreMask.visibilityEraserStops`, from
     * `Config.Hardcore`), so other lights fade with the player light from its centre to its edge
     * (`otherLightFalloff`; `full`: kept whole out to 60% of the radius, the old look), and 1 in the corners outside the disc. Each curve is built
     * once and kept for the page, like the light gradient.
     */
    static getLightVisibilityEraserTexture(full = false): PIXI.Texture {
        const slot = full ? 1 : 0;
        const cached = this.visibilityEraserTextures[slot];
        if (cached) return cached;

        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return PIXI.Texture.EMPTY; // erases nothing

        const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        // The last stop (offset 1, alpha 1) also fills beyond the radius
        for (const [offset, alpha] of visibilityEraserStops(HardcoreConfig.maskFadeStart, HardcoreConfig.maskFadeEnd, full ? 0 : HardcoreConfig.otherLightFalloff)) {
            gradient.addColorStop(offset, `rgba(255, 255, 255, ${alpha})`);
        }
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);

        const texture = PIXI.Texture.from(canvas);
        this.visibilityEraserTextures[slot] = texture;
        return texture;
    }
}
