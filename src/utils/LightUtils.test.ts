import { describe, expect, it } from 'vitest';
import { LightUtils } from './LightUtils';
import type { Light } from '../light/Light';

describe('isLightOnScreen (world-space culling)', () => {
    const ppm = 16; // Config.PixelsPerMeter
    // Visible area in WORLD pixels: camera offset (1600, 1600) plus a 400x300 viewport at zoom 1
    const bounds = [1600, 1600, 2000, 1900] as const;
    /** A fading light far from the origin: Light.update() is skipped while fading, so its sprite still holds the
     *  SCREEN pixels renderLight wrote last frame (here (200, 150)), not world pixels. */
    const fadingLight = (worldX: number, worldY: number) => ({
        sprite: { x: 200, y: 150 },
        radius: 2,
        getPosition: () => ({ x: worldX, y: worldY }),
    }) as unknown as Light;

    it('tests the world position, not stale screen-space sprite coordinates', () => {
        // World (112.5, 109.375) m = (1800, 1750) px: the middle of the view
        expect(LightUtils.isLightOnScreen(fadingLight(1800 / ppm, 1750 / ppm), ...bounds)).toBe(true);
    });

    it('still culls a light whose world position is out of view', () => {
        // Sprite (200, 150) would be "on screen" for bounds starting at 0, but the light is near the origin here
        expect(LightUtils.isLightOnScreen(fadingLight(200 / ppm, 150 / ppm), ...bounds)).toBe(false);
    });

    it('keeps the radius margin: a light just outside the edge but reaching in is drawn', () => {
        expect(LightUtils.isLightOnScreen(fadingLight((2000 + 20) / ppm, 1750 / ppm), ...bounds)).toBe(true);  // 20 px out, r = 32 px
        expect(LightUtils.isLightOnScreen(fadingLight((2000 + 40) / ppm, 1750 / ppm), ...bounds)).toBe(false); // 40 px out
    });
});
