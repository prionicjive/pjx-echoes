// src/utils/ColorUtils.ts
import * as PIXI from 'pixi.js';

export class ColorUtils {
    /**
     * Converts RGB values to a hex number
     */
    public static rgbToHex(r: number, g: number, b: number): number {
        return (r << 16) + (g << 8) + b;
    }

    /**
     * Lightens a color by a given percentage (0-1)
     */
    public static lighten(hex: number, percent: number): number {
        const color = new PIXI.Color(hex);
        const hsl = this.rgbToHsl(color.red * 255, color.green * 255, color.blue * 255);
        hsl.l = Math.min(1, hsl.l + (1 - hsl.l) * percent);
        const rgb = this.hslToRgb(hsl.h, hsl.s, hsl.l);
        return this.rgbToHex(rgb.r, rgb.g, rgb.b);
    }

    /**
     * Darkens a color by a given percentage (0-1)
     */
    public static darken(hex: number, percent: number): number {
        const color = new PIXI.Color(hex);
        const hsl = this.rgbToHsl(color.red * 255, color.green * 255, color.blue * 255);
        hsl.l = Math.max(0, hsl.l - hsl.l * percent);
        const rgb = this.hslToRgb(hsl.h, hsl.s, hsl.l);
        return this.rgbToHex(rgb.r, rgb.g, rgb.b);
    }

    /**
     * Converts RGB to HSL (Hue, Saturation, Lightness)
     */
    private static rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
        r /= 255;
        g /= 255;
        b /= 255;
        
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        let h = 0;
        let s = 0;
        const l = (max + min) / 2;

        if (max !== min) {
            const d = max - min;
            s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
            
            switch (max) {
                case r: h = (g - b) / d + (g < b ? 6 : 0); break;
                case g: h = (b - r) / d + 2; break;
                case b: h = (r - g) / d + 4; break;
            }
            
            h /= 6;
        }

        return { h, s, l };
    }

    /**
     * Converts HSL to RGB
     */
    private static hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
        let r, g, b;

        if (s === 0) {
            r = g = b = l; // achromatic
        } else {
            const hue2rgb = (p: number, q: number, t: number) => {
                if (t < 0) t += 1;
                if (t > 1) t -= 1;
                if (t < 1/6) return p + (q - p) * 6 * t;
                if (t < 1/2) return q;
                if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
                return p;
            };

            const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
            const p = 2 * l - q;
            
            r = hue2rgb(p, q, h + 1/3);
            g = hue2rgb(p, q, h);
            b = hue2rgb(p, q, h - 1/3);
        }

        return {
            r: Math.round(r * 255),
            g: Math.round(g * 255),
            b: Math.round(b * 255)
        };
    }

    /**
     * Converts HSL to hex
     */
    private static hslToHex(h: number, s: number, l: number): number {
        const rgb = this.hslToRgb(h, s, l);
        return this.rgbToHex(rgb.r, rgb.g, rgb.b);
    }

    /**
     * Linearly interpolates two 0xRRGGBB colors channel by channel (rounded to whole channel values).
     * `t` is 0 at `a` and 1 at `b`; it is not clamped.
     */
    public static lerp(a: number, b: number, t: number): number {
        const ar = (a >> 16) & 0xFF, ag = (a >> 8) & 0xFF, ab = a & 0xFF;
        const br = (b >> 16) & 0xFF, bg = (b >> 8) & 0xFF, bb = b & 0xFF;
        const r = Math.round(ar + (br - ar) * t);
        const g = Math.round(ag + (bg - ag) * t);
        const bv = Math.round(ab + (bb - ab) * t);
        return (r << 16) | (g << 8) | bv;
    }

    /**
     * Same as `lerp`, but for colors pre-extracted as [0, 1] float RGB tuples (PIXI `toRgbArray()`), the
     * form hot per-particle code keeps. Interpolates without rounding, then clamps each channel to [0, 1]
     * and packs once, so it never quantizes the endpoints or allocates.
     */
    public static lerpRgb01(a: readonly [number, number, number], b: readonly [number, number, number], t: number): number {
        const r = Math.round(Math.max(0, Math.min(1, a[0] + (b[0] - a[0]) * t)) * 255);
        const g = Math.round(Math.max(0, Math.min(1, a[1] + (b[1] - a[1]) * t)) * 255);
        const bv = Math.round(Math.max(0, Math.min(1, a[2] + (b[2] - a[2]) * t)) * 255);
        return (r << 16) | (g << 8) | bv;
    }

    /**
     * Gets a random color with a minimum brightness (0-1)
     */
    public static getRandomColor(minBrightness: number = 0, maxBrightness: number = 1): number {
        const r = Math.floor(Math.random() * 256);
        const g = Math.floor(Math.random() * 256);
        const b = Math.floor(Math.random() * 256);
        const hsl = this.rgbToHsl(r, g, b);
        hsl.l = Math.max(minBrightness, Math.min(maxBrightness, hsl.l));
        return this.hslToHex(hsl.h, hsl.s, hsl.l);
    }

    /**
     * Returns an array of 16 visually distinct colors with good contrast
     * @returns Array of hex color numbers
     */
    public static getDistinctColors(): number[] {
        // These are hand-picked colors that are visually distinct
        return [
            0xFF5252, // Red
            0x7C4DFF, // Deep Purple
            0x448AFF, // Blue
            0x00B8D4, // Cyan
            0x00BFA5, // Teal
            0x64DD17, // Light Green
            0xFFD600, // Yellow
            0xFF6D00, // Orange
            0xE91E63, // Pink
            0x9C27B0, // Purple
            0x3D5AFE, // Indigo
            0x00B8D4, // Light Blue
            0x1DE9B6, // Teal 200
            0x76FF03, // Lime
            0xFFC400, // Amber
            0xFF3D00  // Deep Orange
        ];
    }
}
