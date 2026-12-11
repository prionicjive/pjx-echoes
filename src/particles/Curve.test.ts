import { describe, expect, it } from 'vitest';
import { colorCurve, curve, Ease, line, solveBezierEase } from './Curve.ts';

describe('solveBezierEase (#188)', () => {
    it('linear is the identity, ends are pinned', () => {
        for (const x of [0, 0.1, 0.5, 0.9, 1]) expect(solveBezierEase(Ease.linear, x)).toBeCloseTo(x, 6);
        expect(solveBezierEase(Ease.inOut, 0)).toBe(0);
        expect(solveBezierEase(Ease.inOut, 1)).toBe(1);
    });

    it('matches the CSS keywords at known points', () => {
        // ease-in-out is symmetric about the middle; ease-in lags, ease-out leads
        expect(solveBezierEase(Ease.inOut, 0.5)).toBeCloseTo(0.5, 5);
        expect(solveBezierEase(Ease.inOut, 0.25) + solveBezierEase(Ease.inOut, 0.75)).toBeCloseTo(1, 5);
        expect(solveBezierEase(Ease.in, 0.5)).toBeCloseTo(0.3153, 3);
        expect(solveBezierEase(Ease.out, 0.5)).toBeCloseTo(0.6847, 3);
    });
});

describe('Curve (#188)', () => {
    it('a line is the old start / end lerp', () => {
        const c = line(0.9, 0.42);
        for (const t of [0, 0.25, 0.5, 1]) expect(c.evaluate(t)).toBeCloseTo(0.9 + (0.42 - 0.9) * t, 10);
    });

    it('holds before the first key and after the last', () => {
        const c = curve({ t: 0.2, v: 3 }, { t: 0.8, v: 5 });
        expect(c.evaluate(0)).toBe(3);
        expect(c.evaluate(1)).toBe(5);
        expect(c.evaluate(0.5)).toBeCloseTo(4, 10);
    });

    it('rises and falls through several keys (fade in, hold, fade out)', () => {
        const c = curve({ t: 0, v: 0 }, { t: 0.2, v: 1 }, { t: 0.7, v: 1, ease: Ease.in }, { t: 1, v: 0 });
        expect(c.evaluate(0.1)).toBeCloseTo(0.5, 10);
        expect(c.evaluate(0.45)).toBe(1);
        expect(c.evaluate(0.85)).toBeCloseTo(1 - solveBezierEase(Ease.in, 0.5), 2);
        expect(c.min).toBe(0);
        expect(c.max).toBe(1);
    });

    it('the eased table stays within 0.5% of the exact bezier', () => {
        const c = line(0, 1, Ease.outQuart);
        for (let i = 0; i <= 100; i++) expect(Math.abs(c.evaluate(i / 100) - solveBezierEase(Ease.outQuart, i / 100))).toBeLessThan(0.005);
    });

    it('min / max count an overshooting ease', () => {
        const c = line(0, 1, [0.3, 1.6, 0.6, 1]); // back-out: passes 1, then settles
        expect(c.max).toBeGreaterThan(1.05);
        expect(c.maxAbs).toBe(c.max);
        expect(c.min).toBe(0);
    });

    it('keys are sorted by t', () => {
        const c = curve({ t: 1, v: 2 }, { t: 0, v: 0 });
        expect(c.evaluate(0.5)).toBeCloseTo(1, 10);
    });
});

describe('ColorCurve (#188)', () => {
    it('evaluates channels in [0, 1] without allocating an output', () => {
        const c = colorCurve({ t: 0, color: 0xff0000 }, { t: 0.5, color: 0x00ff00 }, { t: 1, color: 0x0000ff });
        const out: [number, number, number] = [0, 0, 0];
        c.evaluateInto(0.25, out);
        expect(out[0]).toBeCloseTo(0.5, 10);
        expect(out[1]).toBeCloseTo(0.5, 10);
        expect(out[2]).toBe(0);
        c.evaluateInto(1, out);
        expect(out).toEqual([0, 0, 1]);
    });
});

describe('plain-data curves (#188, hand-edited / editor configs)', () => {
    it('keys with preset ease names and hex strings build the same curves, once', async () => {
        const { resolveCurve, resolveColorCurve } = await import('./Curve.ts');
        const keys = [{ t: 0, v: 0, ease: 'outQuart' as const }, { t: 1, v: 2 }];
        const c = resolveCurve(keys)!;
        expect(c.evaluate(0.3)).toBeCloseTo(line(0, 2, Ease.outQuart).evaluate(0.3), 10);
        expect(resolveCurve(keys)).toBe(c);
        const col = resolveColorCurve([{ t: 0, color: '#ff0000' }, { t: 1, color: 0x0000ff }])!;
        const out: [number, number, number] = [0, 0, 0];
        col.evaluateInto(0.5, out);
        expect(out).toEqual([0.5, 0, 0.5]);
        expect(() => curve({ t: 0, v: 0, ease: 'nope' as never }, { t: 1, v: 1 })).toThrow(/Unknown ease/);
    });
});
