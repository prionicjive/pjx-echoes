// Color helpers that only tests use (production keeps its colors in ColorUtils).
import { ColorUtils } from '../utils/ColorUtils';

/**
 * Converts a hex color number to an RGB object
 */
export function hexToRgb(hex: number): { r: number; g: number; b: number } {
    return {
        r: (hex >> 16) & 0xFF,
        g: (hex >> 8) & 0xFF,
        b: hex & 0xFF
    };
}

/**
 * Creates a gradient between two colors
 * @param startColor Starting color (hex)
 * @param endColor Ending color (hex)
 * @param steps Number of steps in the gradient
 * @returns Array of hex colors
 */
export function createGradient(startColor: number, endColor: number, steps: number): number[] {
    const start = hexToRgb(startColor);
    const end = hexToRgb(endColor);
    const gradient: number[] = [];

    for (let i = 0; i < steps; i++) {
        const ratio = i / (steps - 1);
        const r = Math.round(start.r + (end.r - start.r) * ratio);
        const g = Math.round(start.g + (end.g - start.g) * ratio);
        const b = Math.round(start.b + (end.b - start.b) * ratio);
        gradient.push(ColorUtils.rgbToHex(r, g, b));
    }

    return gradient;
}

/**
 * Gets a color with adjusted brightness
 * @param hex Original color
 * @param factor Brightness factor (0 = black, 1 = original, >1 = brighter)
 * @returns New color with adjusted brightness
 */
export function adjustBrightness(hex: number, factor: number): number {
    const color = hexToRgb(hex);
    color.r = Math.min(255, Math.max(0, color.r * factor));
    color.g = Math.min(255, Math.max(0, color.g * factor));
    color.b = Math.min(255, Math.max(0, color.b * factor));
    return ColorUtils.rgbToHex(color.r, color.g, color.b);
}
