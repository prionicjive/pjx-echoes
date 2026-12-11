import { Color } from 'pixi.js';
import { ParticleEffectOptions } from '../particles/ParticleEffect';
import { effectNameFromPath, ParticleEffectData, validateParticleEffect } from '../particles/ParticleEffectData';
import { PARTICLE_EFFECT_TYPES, ParticleEffectType } from '../particles/types';
import { SpritesheetConfig } from './SpritesheetConfig';

/**
 * Particle effects live as hand-editable JSON, one file per effect in `src/config/particles/` (#192): edit them in
 * the particle editor (`npm run dev`, then `/particles.html`) or by hand. The format is `ParticleEffectData`.
 * Bundled at build time; a bad file fails the build's tests (`ParticleEffectsConfig.test.ts`) and throws here.
 */
export const ParticleEffectFiles: Readonly<Record<string, ParticleEffectData>> = Object.fromEntries(
    Object.entries(import.meta.glob<ParticleEffectData>('./particles/*.json', { eager: true, import: 'default' }))
        .map(([path, data]) => [effectNameFromPath(path), data]),
);

/** A file's data as the options `ParticleEffect` takes: the texture's frame path and `Color` tints. */
export function toEffectOptions(data: ParticleEffectData, name = 'effect'): ParticleEffectOptions {
    const errors = validateParticleEffect(data);
    if (errors.length) throw new Error(`Particle effect "${name}": ${errors.join('; ')}`);
    const { note: _note, particleOptions: o, ...emitter } = data;
    const { startTint, endTint, ...rest } = o;
    return {
        ...emitter,
        emitAngle: emitter.emitAngle ?? 0,
        spreadAmount: emitter.spreadAmount ?? 0,
        texture: SpritesheetConfig.Textures.Particles[data.texture],
        particleOptions: {
            ...rest,
            ...(startTint !== undefined ? { startTint: new Color(startTint) } : {}),
            ...(endTint !== undefined ? { endTint: new Color(endTint) } : {}),
        },
    };
}

/** Every effect the game plays, by name. */
export const ParticleEffectsConfig = Object.fromEntries(PARTICLE_EFFECT_TYPES.map(name => {
    const data = ParticleEffectFiles[name];
    if (!data) throw new Error(`Particle effect "${name}" has no file src/config/particles/${name}.json`);
    return [name, toEffectOptions(data, name)];
})) as Record<ParticleEffectType, ParticleEffectOptions>;
