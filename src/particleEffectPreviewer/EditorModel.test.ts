import { describe, expect, it } from 'vitest';
import type { ParticleOptionsData } from '../particles/ParticleEffectData';
import { readTint, readTrack, setField, tintVarianceFields, varianceFields, varianceOf, writeTint, writeTrack } from './EditorModel';

const base: ParticleOptionsData = {
    maxAge: 1, width: 8, height: 8,
    startAlpha: 1, startAlphaVariance: { min: 0.9, max: 1.1 }, endAlpha: 0, endAlphaVariance: { min: 0.8, max: 1.2 },
    startTint: '#ff0000', endTint: '#0000ff', startTintVariance: { r: { min: 0.9, max: 1.1 } },
};

describe('particle editor model (#192)', () => {
    it('reads a pair as a straight two-key line, and a missing property as its default', () => {
        expect(readTrack(base, 'alpha')).toEqual({ form: 'pair', keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }] });
        expect(readTrack(base, 'speed')).toEqual({ form: 'default', keys: [{ t: 0, v: 0 }, { t: 1, v: 0 }] });
        expect(readTrack(base, 'scaleX').keys[0].v).toBe(1);
    });

    it('keeps a pair a pair while it stays a straight line', () => {
        const o = writeTrack(base, 'alpha', [{ t: 0, v: 0.5 }, { t: 1, v: 0.25 }]);
        expect(o).toMatchObject({ startAlpha: 0.5, endAlpha: 0.25, startAlphaVariance: base.startAlphaVariance });
        expect(o.alpha).toBeUndefined();
        expect(base.startAlpha).toBe(1); // never mutates
    });

    it('turns a pair into a curve once it bends, carrying the start variance over', () => {
        const o = writeTrack(base, 'alpha', [{ t: 1, v: 0 }, { t: 0, v: 1, ease: 'outQuart' }]);
        expect(o.alpha).toEqual([{ t: 0, v: 1, ease: 'outQuart' }, { t: 1, v: 0 }]); // sorted by t
        expect(o.alphaVariance).toEqual(base.startAlphaVariance);
        for (const k of ['startAlpha', 'endAlpha', 'startAlphaVariance', 'endAlphaVariance']) expect(o).not.toHaveProperty(k);
        // Once a curve, a straight line stays a curve
        expect(writeTrack(o, 'alpha', [{ t: 0, v: 1 }, { t: 1, v: 0 }]).alpha).toHaveLength(2);
    });

    it('writes a fresh array every time (built curves are cached by array identity)', () => {
        const keys = [{ t: 0, v: 0 }, { t: 0.5, v: 2 }, { t: 1, v: 0 }];
        const o = writeTrack(base, 'rotation', keys);
        expect(o.rotation).not.toBe(keys);
        expect(o.rotation).toEqual(keys);
    });

    it('offers the variance fields that apply to the current form', () => {
        expect(varianceFields(base, 'alpha').map(f => f.field)).toEqual(['startAlphaVariance', 'endAlphaVariance']);
        const curved = writeTrack(base, 'scaleX', [{ t: 0, v: 1 }, { t: 0.5, v: 2 }, { t: 1, v: 0 }]);
        expect(varianceFields(curved, 'scaleX').map(f => f.field)).toEqual(['scaleVariance']);
        expect(varianceFields(curved, 'rotation').map(f => f.field)).toEqual(['rotationVariance']);
    });

    it('edits tint the same way', () => {
        expect(readTint(base)).toEqual({ form: 'pair', keys: [{ t: 0, color: '#ff0000' }, { t: 1, color: '#0000ff' }] });
        const straight = writeTint(base, [{ t: 0, color: '#00ff00' }, { t: 1, color: '#0000ff' }]);
        expect(straight).toMatchObject({ startTint: '#00ff00', endTint: '#0000ff' });
        const curved = writeTint(base, [{ t: 0, color: '#ff0000' }, { t: 0.5, color: '#ffffff' }, { t: 1, color: '#0000ff' }]);
        expect(curved.tint).toHaveLength(3);
        expect(curved.tintVariance).toEqual(base.startTintVariance);
        expect(curved).not.toHaveProperty('startTint');
        expect(tintVarianceFields(curved).map(f => f.field)).toEqual(['tintVariance']);
    });

    it('sets and clears fields, dropping empty objects', () => {
        expect(setField({ a: 1 }, 'b', 2)).toEqual({ a: 1, b: 2 });
        expect(setField({ a: 1, b: 2 }, 'b', undefined)).toEqual({ a: 1 });
        expect(setField({ a: 1 }, 'v', { min: undefined })).toEqual({ a: 1 });
        expect(varianceOf(undefined, undefined, true)).toBeUndefined();
        expect(varianceOf(0.5, undefined, false)).toEqual({ min: 0.5 });
        expect(varianceOf(1, 2, true)).toEqual({ min: 1, max: 2, absolute: true });
    });
});
