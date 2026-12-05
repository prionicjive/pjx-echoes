/**
 * Hardcore Mode mask maths (pure: no PIXI / DOM). `LightFalloffFilter`'s shader runs `maskAlpha` per pixel;
 * this JS twin pins its behaviour in plain-Node tests.
 *
 * The lightmap brightness is NORMALISED by the player light's current peak (`lightmapPeak`), so the mask is a
 * function of the distance from the player (and of torch light near it), not of the light's alpha. The player
 * light's alpha starts anywhere in `baseAlpha ± alphaVariance` (0.1..0.9) and the Anti sting multiplies it by
 * `alphaDip`: an absolute threshold would dim the orb on spawn and on every sting. Radius flicker and sting
 * still move the fade edge; alpha flicker still shows in the light itself.
 */

/** Peak alpha of `GraphicsUtils.getRadialGradientTexture()` (its centre colour stop). */
export const LIGHT_GRADIENT_PEAK = 0.6;

/** Below this light alpha the peak is clamped, so a fully faded light never divides by ~0. */
const MIN_PEAK_ALPHA = 0.02;

/**
 * Lightmap brightness at the centre of a light drawn with sprite alpha `alpha` (every skin's player light tint
 * has a full 0xff channel, so the brightest channel equals gradient peak x alpha).
 */
export function lightmapPeak(alpha: number): number {
    return LIGHT_GRADIENT_PEAK * Math.max(alpha, MIN_PEAK_ALPHA);
}

/** GLSL `smoothstep`. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

/** Entity opacity for lightmap brightness `lum` (brightest channel), given the player light's peak. */
export function maskAlpha(lum: number, peak: number, fadeStart: number, fadeEnd: number): number {
    return smoothstep(fadeStart, fadeEnd, lum / peak);
}

/** An axis-aligned rectangle written in place (PIXI's `Rectangle` fits it). */
export interface MutableRect { x: number; y: number; width: number; height: number }

/** The visible world area in world pixels (`CameraManager.getCameraOffset()` + viewport / scale). */
export interface ViewRect { left: number; top: number; right: number; bottom: number }

/** World pixels added around the light's box, and the overlap the box must keep with the view. */
export const FILTER_AREA_PAD_PX = 4;

/**
 * Hardcore Mode's entity filter area: the player light's bounding box in world pixels, padded by
 * `FILTER_AREA_PAD_PX` (light at `x`, `y`, `radius` in meters). The Hardcore lightmap is black beyond the player
 * light's radius (`LightRenderPipeline` erases the other lights at and beyond it), so `LightFalloffFilter` has
 * nothing to show outside this box, and PIXI then renders and shades only the box instead of the whole screen.
 *
 * Writes `out` and returns true, or returns false (leaving `out` untouched) for a non-positive or non-finite
 * light, or a box that does not overlap `view` by at least the pad. The caller must then fall back to automatic
 * bounds: PIXI skips a filter whose on-screen area is empty and draws its content UNMASKED.
 */
export function lightFilterArea(x: number, y: number, radius: number, ppm: number, view: ViewRect, out: MutableRect): boolean {
    const pad = FILTER_AREA_PAD_PX;
    const half = radius * ppm + pad;
    const left = x * ppm - half;
    const top = y * ppm - half;
    const right = x * ppm + half;
    const bottom = y * ppm + half;
    // Written so that any NaN fails the test
    const overlaps = radius > 0
        && right >= view.left + pad && left <= view.right - pad
        && bottom >= view.top + pad && top <= view.bottom - pad;
    if (!overlaps || !Number.isFinite(left + top + right + bottom)) return false;
    out.x = left;
    out.y = top;
    out.width = right - left;
    out.height = bottom - top;
    return true;
}

/**
 * Share of a non-player light (torch, Sentry, Anti, exit, switch) kept in Hardcore Mode at distance fraction `d`
 * from the player light (0 centre, 1 radius). It is the entity mask's own curve (`maskAlpha` of the player light
 * alone, whose normalised brightness is 1 - d), so other lights glow at their full normal-play strength wherever
 * entities are fully visible, and fade out exactly where entities do.
 */
export function lightVisibility(d: number, fadeStart: number, fadeEnd: number): number {
    return smoothstep(fadeStart, fadeEnd, 1 - d);
}

/**
 * Colour stops ([offset, alpha], offset 0 = centre, 1 = radius) of the `'erase'` sprite that applies
 * `lightVisibility` to the lightmap: alpha = 1 - visibility, so 0 inside and 1 at the radius and beyond (a canvas
 * gradient repeats its last stop). The stops are dense across the fade band, because a canvas gradient
 * interpolates linearly between them.
 */
export function visibilityEraserStops(fadeStart: number, fadeEnd: number, steps = 16): [number, number][] {
    const stops: [number, number][] = [[0, 0]];
    const from = 1 - fadeEnd;
    const to = 1 - fadeStart;
    for (let i = 0; i <= steps; i++) {
        const d = from + (to - from) * (i / steps);
        stops.push([d, 1 - lightVisibility(d, fadeStart, fadeEnd)]);
    }
    stops.push([1, 1]);
    return stops;
}
