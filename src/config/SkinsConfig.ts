import { FiltersConfig } from './FiltersConfig';

/** Live-mutable CRT parameters. All fields are required so switching skins never leaks old values. */
interface CrtPreset {
    enabled: boolean;
    curvature: number;
    lineWidth: number;
    lineContrast: number;
    vignetting: number;
    vignettingAlpha: number;
    vignettingBlur: number;
    noise: number;
    noiseSize: number;
}

/**
 * Live-mutable AdvancedBloom parameters (see FiltersConfig.bloom for the fixed ones).
 * `threshold` (0..1): only pixels brighter than this bloom — higher keeps more of the scene dark.
 * `bloomScale`: intensity of the added glow.
 */
interface BloomPreset {
    enabled: boolean;
    threshold: number;
    bloomScale: number;
}

/** A cosmetic bundle: player visuals + post-processing look. */
export interface SkinPreset {
    id: string;
    name: string;
    /** Player sprite tint (the sprite texture is pure white, so this is the true color). */
    ballColor: number;
    /** Player light color oscillation range. */
    lightStart: number;
    lightEnd: number;
    /** Player particle trail color over its lifetime. */
    trailStart: number;
    trailEnd: number;
    bloom: BloomPreset;
    crt: CrtPreset;
}

// Contrast rule for skin colors: the ball, light start and trail start must stay visually
// distinct (CIELAB ΔE ≳ 30, or a clear hue gap) from every world entity color — Torch gold,
// Sentry purple, Switch/Gate blue, Exit green/aqua, Stalker crimson. The clear space is cool cyan,
// orange, hot pink (between Stalker crimson and Sentry purple) and low-chroma near-whites. Skins only ever recolor the
// player: never change entity/pickup colors to make room for a skin.

// The default CRT look.
const CRT_DEFAULT: CrtPreset = { ...FiltersConfig.crt, enabled: true };

const CyanSkin: SkinPreset = {
    id: 'cool-cyan',
    name: 'Cool Cyan',
    ballColor: 0x32ddff,
    lightStart: 0x55aaff,
    lightEnd: 0x77edff,
    trailStart: 0x32ddff,
    trailEnd: 0x0a4a7a, // Deep ocean
    bloom: { enabled: true, threshold: FiltersConfig.bloom.threshold, bloomScale: FiltersConfig.bloom.bloomScale },
    crt: CRT_DEFAULT, // The original look
};

export const SkinsConfig = {
    /** Skin used when nothing valid is saved. */
    defaultSkinId: CyanSkin.id,
    /**
     * Cool Cyan is the one loadout (#178): the intro's skin picker and the K preview key are gone, and the other four
     * presets (Ember, Retro Neon CRT, Ghost, High-Bloom Solar) live in git history for the customization screen
     * (#179). A save naming any other id loads as the default (`SkinManager`).
     */
    presets: [CyanSkin] as readonly SkinPreset[],
};
