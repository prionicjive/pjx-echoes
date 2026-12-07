// src/utils/ColorUtils.ts
import * as PIXI from 'pixi.js';
import { hslToRgb, lerpColor, rgbToHex, rgbToHsl } from './ColorMath';

export class ColorUtils {
    /**
     * Lightens a color by a given percentage (0-1)
     */
    public static lighten(hex: number, percent: number): number {
        const color = new PIXI.Color(hex);
        const hsl = rgbToHsl(color.red * 255, color.green * 255, color.blue * 255);
        hsl.l = Math.min(1, hsl.l + (1 - hsl.l) * percent);
        const rgb = hslToRgb(hsl.h, hsl.s, hsl.l);
        return rgbToHex(rgb.r, rgb.g, rgb.b);
    }

    /**
     * Darkens a color by a given percentage (0-1)
     */
    public static darken(hex: number, percent: number): number {
        const color = new PIXI.Color(hex);
        const hsl = rgbToHsl(color.red * 255, color.green * 255, color.blue * 255);
        hsl.l = Math.max(0, hsl.l - hsl.l * percent);
        const rgb = hslToRgb(hsl.h, hsl.s, hsl.l);
        return rgbToHex(rgb.r, rgb.g, rgb.b);
    }

    /**
     * Linearly interpolates two 0xRRGGBB colors channel by channel (rounded to whole channel values).
     * `t` is 0 at `a` and 1 at `b`; it is not clamped. Pure code calls `lerpColor` (utils/ColorMath) directly.
     */
    public static lerp(a: number, b: number, t: number): number {
        return lerpColor(a, b, t);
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
     * 0xRRGGBB -> 0xBBGGRR. PIXI's `Particle.tint` setter stores a number as-is and its shader reads it as BGR, so
     * a plain 0xRRGGBB would swap red and blue (`ParticleEffect`).
     */
    public static rgbToBgr(rgb: number): number {
        return ((rgb & 0xff) << 16) | (rgb & 0xff00) | ((rgb >> 16) & 0xff);
    }
}
