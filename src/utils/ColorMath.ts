// Pure packed-RGB color math (no PIXI). `ColorUtils` exposes it to the PIXI side.

/** Per-channel linear blend of two 0xRRGGBB colors, rounded to whole channel values. */
export function lerpColor(a: number, b: number, t: number): number {
    const ar = (a >> 16) & 0xFF, ag = (a >> 8) & 0xFF, ab = a & 0xFF;
    const br = (b >> 16) & 0xFF, bg = (b >> 8) & 0xFF, bb = b & 0xFF;
    const r = Math.round(ar + (br - ar) * t);
    const g = Math.round(ag + (bg - ag) * t);
    const bv = Math.round(ab + (bb - ab) * t);
    return (r << 16) | (g << 8) | bv;
}

/** Packs 0-255 channels into 0xRRGGBB. */
export function rgbToHex(r: number, g: number, b: number): number {
    return (r << 16) + (g << 8) + b;
}

/** 0-255 RGB -> HSL, each component in [0, 1]. */
export function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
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

/** HSL (each in [0, 1]) -> rounded 0-255 RGB. */
export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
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

function hslToHex(h: number, s: number, l: number): number {
    const rgb = hslToRgb(h, s, l);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/**
 * A random color with its HSL lightness clamped to [minBrightness, maxBrightness]. Uses `Math.random`, NOT a
 * seeded generator: level generation only reaches it once the 16 `distinctColors()` run out.
 */
export function randomColor(minBrightness: number = 0, maxBrightness: number = 1): number {
    const r = Math.floor(Math.random() * 256);
    const g = Math.floor(Math.random() * 256);
    const b = Math.floor(Math.random() * 256);
    const hsl = rgbToHsl(r, g, b);
    hsl.l = Math.max(minBrightness, Math.min(maxBrightness, hsl.l));
    return hslToHex(hsl.h, hsl.s, hsl.l);
}

/**
 * 16 hand-picked, visually distinct exit/gate colors (all different; length 16 is part of the RNG contract:
 * placement draws `rng.nextInt(palette.length)`). Returns a fresh array (callers splice it).
 */
export function distinctColors(): number[] {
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
        0xFF96D2, // Orchid (was a duplicate of Cyan 0x00B8D4; picked for CIELAB ΔE >= 44 from every palette, entity and skin color)
        0x1DE9B6, // Teal 200
        0x76FF03, // Lime
        0xFFC400, // Amber
        0xFF3D00  // Deep Orange
    ];
}

/**
 * Bloom extract weight: the JS twin of `BloomCrtFilter`'s extract shader, pinned in plain-Node tests. `brightness` is
 * the pixel's HSL lightness ((max + min) / 2 of its channels). With `knee` 0 it is the hard cutoff (1 strictly above
 * `threshold`, else 0); with a positive knee it eases in over [threshold - knee, threshold + knee], so a region that
 * crosses the threshold (two lights overlapping, a flickering light) glows gradually instead of all at once.
 */
export function bloomWeight(brightness: number, threshold: number, knee: number): number {
    if (!(knee > 0)) return brightness > threshold ? 1 : 0;
    const t = Math.min(1, Math.max(0, (brightness - (threshold - knee)) / (2 * knee)));
    return t * t * (3 - 2 * t);
}
