import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formatJson, orderEffect, validateParticleEffect, type ParticleEffectData } from '../particles/ParticleEffectData';
import { PARTICLE_EFFECT_TYPES } from '../particles/types';
import { ParticleEffectFiles, ParticleEffectsConfig, toEffectOptions } from './ParticleEffectsConfig';
import { SpritesheetConfig } from './SpritesheetConfig';

const DIR = 'src/config/particles';
const files = readdirSync(DIR).filter(f => f.endsWith('.json'));

/** Every game source (.ts, .json) under src/ but tests, test helpers, the editors and the config that lists the names. */
function gameSources(): Array<[string, string]> {
    const skip = /\.test\.ts$|^src\/(testing|particleEffectPreviewer|entityEditor|audioAudition|typeSpecimen)\/|SpritesheetConfig\.ts$/;
    return (readdirSync('src', { recursive: true }) as string[])
        .map(f => `src/${f.replace(/\\/g, '/')}`)
        .filter(p => /\.(ts|json)$/.test(p) && !skip.test(p))
        .map(p => [p, readFileSync(p, 'utf8')]);
}

describe('particle effect files (#192)', () => {
    it('every effect the game plays has a file, and every file loads', () => {
        for (const name of PARTICLE_EFFECT_TYPES) expect(files, name).toContain(`${name}.json`);
        expect(Object.keys(ParticleEffectFiles).sort()).toEqual(files.map(f => f.replace('.json', '')).sort());
    });

    // AGENT-6 (#155): knip can't see a name only a JSON file or a string list holds, so dead presets hid here
    // Draft files outside PARTICLE_EFFECT_TYPES are allowed (the editor marks them "not used in game yet"), but they
    // don't count as drawing a texture
    it('lists no effect the game never plays, and no particle texture nothing in the game draws', () => {
        const game = new Set<string>(PARTICLE_EFFECT_TYPES.map(n => `${DIR}/${n}.json`));
        const sources = gameSources().filter(([p]) => !p.endsWith('particles/types.ts') && (!p.startsWith(`${DIR}/`) || game.has(p)));
        const named = (forms: RegExp[], skip?: string) => sources.some(([p, text]) => p !== skip && forms.some(f => f.test(text)));
        const effectForms = (n: string) => [new RegExp(`['"]${n}['"]`), new RegExp(`ParticleEffectsConfig\\.${n}\\b`)];
        expect(PARTICLE_EFFECT_TYPES.filter(n => !named(effectForms(n), `${DIR}/${n}.json`)), 'effects nothing plays').toEqual([]);
        const textureForms = (t: string) => [new RegExp(`"texture": "${t}"`), new RegExp(`Particles\\.${t}\\b`)];
        expect(Object.keys(SpritesheetConfig.Textures.Particles).filter(t => !named(textureForms(t))), 'textures nothing draws').toEqual([]);
    });

    it.each(files)('%s passes the checks a hand edit gets', file => {
        const data = JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8'));
        expect(validateParticleEffect(data)).toEqual([]);
    });

    it.each(files)('%s is laid out as the editor writes it (Save makes small diffs)', file => {
        const text = readFileSync(`${DIR}/${file}`, 'utf8');
        expect(formatJson(orderEffect(JSON.parse(text)))).toBe(text);
    });

    it('turns a file into the options ParticleEffect takes', () => {
        const o = ParticleEffectsConfig.StalkerBurst;
        expect(o.texture).toBe(SpritesheetConfig.Textures.Particles.circleSoftSmall);
        expect(o.particleOptions.startTint?.toNumber()).toBe(0xffffff);
        expect(o.burstCount).toBe(14);
        // Curve keys and ease names pass straight through for Curve.ts to build
        const data: ParticleEffectData = {
            texture: 'circle',
            particleOptions: { maxAge: 1, width: 4, height: 4, alpha: [{ t: 0, v: 0, ease: 'outQuart' }, { t: 1, v: 1 }], tint: [{ t: 0, color: '#ff0000' }] },
        };
        const opts = toEffectOptions(data);
        expect(opts.emitAngle).toBe(0);
        expect(opts.spreadAmount).toBe(0);
        expect(opts.particleOptions.alpha).toBe(data.particleOptions.alpha);
        expect(() => toEffectOptions({ ...data, texture: 'nope' as never }, 'Bad')).toThrow(/Particle effect "Bad": texture must be one of/);
    });
});

describe('validateParticleEffect', () => {
    const ok: ParticleEffectData = { texture: 'circle', particleOptions: { maxAge: 1, width: 4, height: 4 } };

    it('accepts a minimal effect', () => {
        expect(validateParticleEffect(ok)).toEqual([]);
    });

    it('names what a hand edit got wrong', () => {
        const bad = {
            texture: 'circle', emitPerSecnd: 3, emitPerSecond: 0,
            particleOptions: {
                maxAge: 1, width: 4, startTint: 'red', endAlfa: 0,
                alpha: [{ t: 0, v: 1, ease: 'bouncy' }, { t: 1 }],
                tint: [{ t: 0, color: '#12345' }],
            },
        };
        expect(validateParticleEffect(bad)).toEqual([
            'unknown field "emitPerSecnd"',
            'emitPerSecond must be above 0',
            'unknown field "particleOptions.endAlfa"',
            'particleOptions.height must be a number',
            'particleOptions.startTint must be "#rrggbb"',
            'particleOptions.alpha[0].ease must be one of linear, in, out, inOut, outQuart, inQuart or [x1, y1, x2, y2] with x1, x2 in 0..1',
            'particleOptions.alpha[1] needs a number v',
            'particleOptions.tint[0].color must be "#rrggbb"',
        ]);
        expect(validateParticleEffect([])).toEqual(['the file must hold one JSON object']);
    });

    it('accepts custom bezier eases only with x in 0..1', () => {
        const withEase = (ease: unknown) => ({ ...ok, particleOptions: { ...ok.particleOptions, alpha: [{ t: 0, v: 1, ease }, { t: 1, v: 0 }] } });
        expect(validateParticleEffect(withEase([0.2, 1.6, 0.4, 1]))).toEqual([]);
        expect(validateParticleEffect(withEase([1.2, 0, 0.4, 1]))).toHaveLength(1);
    });
});

describe('formatJson', () => {
    it('keeps short objects and lists on one line and breaks long ones', () => {
        expect(formatJson({ a: 1, v: { min: 0.9, max: 1.1 }, keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }] }, 60)).toMatchInlineSnapshot(`
          "{
            "a": 1,
            "v": { "min": 0.9, "max": 1.1 },
            "keys": [{ "t": 0, "v": 1 }, { "t": 1, "v": 0 }]
          }
          "
        `);
        expect(formatJson({ keys: [{ t: 0, v: 1, ease: 'outQuart' }, { t: 0.5, v: 0.25 }, { t: 1, v: 0 }] }, 50)).toMatchInlineSnapshot(`
          "{
            "keys": [
              { "t": 0, "v": 1, "ease": "outQuart" },
              { "t": 0.5, "v": 0.25 },
              { "t": 1, "v": 0 }
            ]
          }
          "
        `);
    });

    it('drops undefined fields', () => {
        expect(formatJson({ a: undefined, b: 2 })).toBe('{ "b": 2 }\n');
    });
});
