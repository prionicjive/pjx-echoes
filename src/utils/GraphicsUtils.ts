import * as PIXI from 'pixi.js';
import { LIGHT_GRADIENT_PEAK } from '../core/HardcoreMask.ts';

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

    private static inverseRadialTexture: PIXI.Texture | null = null;

    /**
     * Hardcore Mode's falloff eraser (`LightRenderPipeline`, drawn with the `'erase'` blend mode): alpha rises
     * linearly from 0 at the centre to 1 at the edge, the inverse of `getRadialGradientTexture`'s linear falloff,
     * and stays 1 in the corners outside the disc. Built once and kept for the page, like the light gradient.
     */
    static getInverseRadialGradientTexture(): PIXI.Texture {
        if (this.inverseRadialTexture) return this.inverseRadialTexture;

        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return PIXI.Texture.EMPTY; // erases nothing

        const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        gradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
        gradient.addColorStop(1, 'rgba(255, 255, 255, 1)'); // the last stop also fills beyond the radius
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, size, size);

        this.inverseRadialTexture = PIXI.Texture.from(canvas);
        return this.inverseRadialTexture;
    }
}
