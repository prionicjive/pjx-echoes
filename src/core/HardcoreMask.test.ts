import { describe, expect, it } from 'vitest';
import { GameFeelConfig } from '../config/GameFeelConfig';
import { HardcoreConfig } from '../config/HardcoreConfig';
import { LightsConfig } from '../config/LightsConfig';
import { LIGHT_GRADIENT_PEAK, lightmapPeak, maskAlpha, smoothstep } from './HardcoreMask';

const { maskFadeStart, maskFadeEnd } = HardcoreConfig;
const { baseAlpha, alphaVariance } = LightsConfig.PlayerLight;
const dip = GameFeelConfig.AntiSting.flicker.alphaDip;

/** Every player light alpha the game can produce: spawn range (base ± variance) and the Anti sting dip on it. */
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
