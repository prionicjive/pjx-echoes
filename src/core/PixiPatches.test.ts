import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read the version from disk: importing PixiPatches would load pixi.js (tests stay pure)
const PATCH = readFileSync(new URL('./PixiPatches.ts', import.meta.url), 'utf8');
const FIXED_IN = PATCH.match(/PARTICLE_FILTER_OFFSET_FIXED_IN = '([\d.]+)'/)![1];
const PIXI_VERSION: string = JSON.parse(
    readFileSync(new URL('../../node_modules/pixi.js/package.json', import.meta.url), 'utf8'),
).version;

const parse = (v: string) => v.split('-')[0].split('.').map(Number);
const atLeast = (v: string, min: string) => {
    const [a, b] = [parse(v), parse(min)];
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return true;
};

describe('PixiPatches', () => {
    it(`the ParticleContainer filter-offset patch is still needed (pixi.js ${PIXI_VERSION} < ${FIXED_IN})`, () => {
        expect(
            atLeast(PIXI_VERSION, FIXED_IN),
            `pixi.js ${PIXI_VERSION} fixes the ParticleContainer filter offset upstream: delete patchParticleFilterOffset() ` +
            `(src/core/PixiPatches.ts) and its call in Game.init, or it subtracts the offset twice (#115)`,
        ).toBe(false);
    });

    it('version compare', () => {
        expect(atLeast('8.9.2', '8.23.0')).toBe(false);
        expect(atLeast('8.23.0', '8.23.0')).toBe(true);
        expect(atLeast('8.24.1', '8.23.0')).toBe(true);
        expect(atLeast('9.0.0-rc.1', '8.23.0')).toBe(true);
    });
});
