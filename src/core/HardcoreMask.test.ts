import { describe, expect, it } from 'vitest';
import { GameFeelConfig } from '../config/GameFeelConfig';
import { HardcoreConfig } from '../config/HardcoreConfig';
import { EntityLooks } from '../config/EntityLooks';
import { FILTER_AREA_PAD_PX, LIGHT_GRADIENT_PEAK, lightFilterArea, lightmapPeak, lightVisibility, maskAlpha, smoothstep, visibilityEraserStops, type MutableRect } from './HardcoreMask';

const { maskFadeStart, maskFadeEnd } = HardcoreConfig;
const { baseAlpha, alphaVariance } = EntityLooks.Player.light!;
const dip = GameFeelConfig.Sting.flicker.alphaDip;

/** Every player light alpha the game can produce: spawn range (base ± variance) and the sting dip on it. */
const ALPHAS = [
    (baseAlpha - alphaVariance) * dip, // spawned at the bottom of the range, then stung
    baseAlpha - alphaVariance,         // spawn minimum (0.1)
    baseAlpha * dip,                   // stung during a normal flicker
    baseAlpha,
    baseAlpha + alphaVariance,         // flicker maximum
];

/** Lightmap brightness of the player light alone at distance fraction `d` (0 centre, 1 radius): linear gradient. */
const playerLum = (alpha: number, d: number) => LIGHT_GRADIENT_PEAK * alpha * Math.max(0, 1 - d);

describe('Hardcore mask', () => {
    it('smoothstep matches GLSL at the edges and midpoint', () => {
        expect(smoothstep(0.2, 0.4, 0.1)).toBe(0);
        expect(smoothstep(0.2, 0.4, 0.5)).toBe(1);
        expect(smoothstep(0.2, 0.4, 0.3)).toBeCloseTo(0.5);
    });

    it.each(ALPHAS)('player orb and the inner half of the light stay fully opaque at alpha %f', alpha => {
        const peak = lightmapPeak(alpha);
        expect(maskAlpha(playerLum(alpha, 0), peak, maskFadeStart, maskFadeEnd)).toBe(1);
        expect(maskAlpha(playerLum(alpha, 0.5), peak, maskFadeStart, maskFadeEnd)).toBe(1);
    });

    it.each(ALPHAS)('fades monotonically to 0 at the radius at alpha %f', alpha => {
        const peak = lightmapPeak(alpha);
        let prev = 1;
        for (let d = 0; d <= 1.0001; d += 0.05) {
            const a = maskAlpha(playerLum(alpha, d), peak, maskFadeStart, maskFadeEnd);
            expect(a).toBeLessThanOrEqual(prev + 1e-12);
            prev = a;
        }
        expect(maskAlpha(playerLum(alpha, 1), peak, maskFadeStart, maskFadeEnd)).toBe(0);
        expect(maskAlpha(playerLum(alpha, 0.9), peak, maskFadeStart, maskFadeEnd)).toBeLessThan(0.5); // a real soft edge
    });

    it('clamps the peak for a fully faded light (no divide by ~0)', () => {
        expect(lightmapPeak(0)).toBeGreaterThan(0);
        expect(Number.isFinite(maskAlpha(0, lightmapPeak(0), maskFadeStart, maskFadeEnd))).toBe(true);
    });
});

describe('HardcoreMask: entity filter area (player light box)', () => {
    const ppm = 16;
    const pad = FILTER_AREA_PAD_PX;
    /** A 640x360 world-pixel view with its top-left at (100, 50). */
    const view = { left: 100, top: 50, right: 740, bottom: 410 };
    const fresh = (): MutableRect => ({ x: -1, y: -1, width: -1, height: -1 });

    it("is the light's padded bounding box in world pixels", () => {
        const out = fresh();
        expect(lightFilterArea(20, 15, 5, ppm, view, out)).toBe(true);
        // Centre (320, 240) px, radius 80 px
        expect(out).toEqual({ x: 320 - 80 - pad, y: 240 - 80 - pad, width: 160 + 2 * pad, height: 160 + 2 * pad });
    });

    it('covers the whole light disc, whatever its radius', () => {
        for (const radius of [0.5, 3, 7.25, 40]) {
            const out = fresh();
            expect(lightFilterArea(25, 12, radius, ppm, view, out)).toBe(true);
            expect(out.x).toBeLessThan((25 - radius) * ppm);
            expect(out.y).toBeLessThan((12 - radius) * ppm);
            expect(out.x + out.width).toBeGreaterThan((25 + radius) * ppm);
            expect(out.y + out.height).toBeGreaterThan((12 + radius) * ppm);
        }
    });

    it('keeps a box that only partly overlaps the view (PIXI clips it to the screen)', () => {
        const out = fresh();
        // Centre 30 px left of the view: the box still reaches 50 px into it
        expect(lightFilterArea((view.left - 30) / ppm, 15, 5, ppm, view, out)).toBe(true);
        expect(out.x).toBeLessThan(view.left);
    });

    it('refuses a box that misses the view (PIXI would skip the filter and draw entities unmasked)', () => {
        const r = 5;
        const far = (r * ppm + pad) / ppm; // centre distance at which the box edge touches the view edge
        const cases: [number, number][] = [
            [view.left / ppm - far - 1, 15],   // left
            [view.right / ppm + far + 1, 15],  // right
            [20, view.top / ppm - far - 1],    // above
            [20, view.bottom / ppm + far + 1], // below
            [view.left / ppm - far, 15],       // touching the left edge only: under the required overlap
        ];
        for (const [x, y] of cases) {
            const out = fresh();
            expect(lightFilterArea(x, y, r, ppm, view, out)).toBe(false);
            expect(out).toEqual(fresh()); // untouched
        }
    });

    it('refuses a non-positive or non-finite light', () => {
        for (const [x, y, r] of [[20, 15, 0], [20, 15, -1], [NaN, 15, 5], [20, NaN, 5], [20, 15, NaN], [Infinity, 15, 5], [20, 15, Infinity]]) {
            expect(lightFilterArea(x, y, r, ppm, view, fresh())).toBe(false);
        }
    });
});

describe('HardcoreMask: other lights in masked play (light visibility eraser)', () => {
    /** The old curve (falloff 0, the `?debug` Others A/B). */
    const vis = (d: number) => lightVisibility(d, maskFadeStart, maskFadeEnd);
    const { otherLightFalloff } = HardcoreConfig;
    const dimmed = (d: number) => lightVisibility(d, maskFadeStart, maskFadeEnd, otherLightFalloff);

    it('dims other lights away from the orb (light bleed fix): full at the centre, never above the old curve', () => {
        expect(otherLightFalloff).toBeGreaterThan(0);
        expect(otherLightFalloff).toBeLessThan(1); // 1 (the player light's own gradient) left them barely visible
        expect(dimmed(0)).toBe(1);
        expect(dimmed(1 - maskFadeStart)).toBeCloseTo(0, 12);
        expect(dimmed(1)).toBe(0);
        expect(dimmed(1.5)).toBe(0);
        let prev = 1;
        for (let d = 0; d <= 1.0001; d += 0.01) {
            const v = dimmed(d);
            expect(v).toBeLessThanOrEqual(prev + 1e-12);
            expect(v).toBeLessThanOrEqual(vis(d) + 1e-12);
            expect(v).toBeCloseTo(vis(d) * Math.max(0, 1 - d) ** otherLightFalloff, 12);
            prev = v;
        }
        // Half way out the old curve kept them whole; now they are clearly dimmer, yet well above the player's own 0.5
        expect(dimmed(0.5)).toBeLessThan(0.8);
        expect(dimmed(0.5)).toBeGreaterThan(0.5);
    });

    it('keeps other lights at full strength where entities are fully visible, and none beyond the radius (falloff 0)', () => {
        expect(vis(0)).toBe(1);
        expect(vis(1 - maskFadeEnd)).toBe(1); // 60% of the radius with the shipped config
        expect(vis(1 - maskFadeStart)).toBeCloseTo(0, 12); // 1 - (1 - 0.03) is not exactly 0.03
        expect(vis(1)).toBe(0);
        expect(vis(1.5)).toBe(0);
        let prev = 1;
        for (let d = 0; d <= 1.0001; d += 0.01) {
            expect(vis(d)).toBeLessThanOrEqual(prev + 1e-12);
            prev = vis(d);
        }
    });

    it.each(ALPHAS)('fades other lights exactly where entities fade (player light alpha %f)', alpha => {
        for (let d = 0; d <= 1.0001; d += 0.05) {
            expect(vis(d)).toBeCloseTo(maskAlpha(playerLum(alpha, d), lightmapPeak(alpha), maskFadeStart, maskFadeEnd), 9);
        }
    });

    it.each([0, otherLightFalloff])('eraser stops (falloff %f) are ordered, run 0 -> 1 and reproduce 1 - visibility between stops', falloff => {
        const vis = (d: number) => lightVisibility(d, maskFadeStart, maskFadeEnd, falloff);
        const stops = visibilityEraserStops(maskFadeStart, maskFadeEnd, falloff);
        expect(stops[0]).toEqual([0, 0]);
        expect(stops[stops.length - 1]).toEqual([1, 1]);
        for (let i = 1; i < stops.length; i++) {
            expect(stops[i][0]).toBeGreaterThanOrEqual(stops[i - 1][0]);
            expect(stops[i][1]).toBeGreaterThanOrEqual(stops[i - 1][1] - 1e-12);
            expect(stops[i][0]).toBeLessThanOrEqual(1);
        }
        // What the canvas draws: linear interpolation between neighbouring stops
        const drawn = (d: number) => {
            for (let i = 1; i < stops.length; i++) {
                const [o0, a0] = stops[i - 1];
                const [o1, a1] = stops[i];
                if (d <= o1) return o1 === o0 ? a1 : a0 + (a1 - a0) * (d - o0) / (o1 - o0);
            }
            return 1;
        };
        for (let d = 0; d <= 1.0001; d += 0.005) {
            expect(Math.abs(drawn(d) - (1 - vis(d)))).toBeLessThan(0.01); // under 3 of 255 alpha levels
        }
    });
});
