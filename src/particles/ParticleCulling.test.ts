import { describe, expect, it } from 'vitest';
import { circleInView, emissionFraction, maxVaried, particleReach } from './ParticleCulling.ts';
import { curve, line } from './Curve.ts';

describe('maxVaried', () => {
    it('relative and absolute variance', () => {
        expect(maxVaried(10)).toBe(10);
        expect(maxVaried(10, { min: 0.5, max: 1.5 })).toBe(15);
        expect(maxVaried(10, { min: 2, max: 30, absolute: true })).toBe(30);
    });
});

describe('particleReach (#149)', () => {
    it('longest life at the fastest speed, plus half the largest drawn size', () => {
        expect(particleReach({
            maxAge: 1, maxAgeVariance: { max: 2 },
            startSpeed: 10, endSpeed: 30,
            startScaleX: 1, endScaleX: 0.5, startScaleY: 2, endScaleY: 1,
            width: 8, height: 4,
        })).toBe(2 * 30 + 8 * 2 * 0.5);
    });
});

describe('circleInView', () => {
    const view = { x: 0, y: 0, width: 100, height: 50 };
    it('inside, touching, and outside the margin', () => {
        expect(circleInView(50, 25, 1, view, 0)).toBe(true);
        expect(circleInView(110, 25, 10, view, 0)).toBe(true);
        expect(circleInView(111, 25, 10, view, 0)).toBe(false);
        expect(circleInView(111, 25, 10, view, 5)).toBe(true);
        expect(circleInView(-20, -20, 5, view, 0)).toBe(false);
    });
});

describe('emissionFraction (RISK-7)', () => {
    it('spreads a frame\'s emissions between the previous and current position', () => {
        expect(emissionFraction(0, 0.1)).toBe(1);
        expect(emissionFraction(0.05, 0.1)).toBeCloseTo(0.5);
        expect(emissionFraction(0.2, 0.1)).toBe(0); // carried in from an earlier frame: at the previous position
        expect(emissionFraction(0, 0)).toBe(1);
    });
});

describe('particleReach with curves and a spawn ring (#188)', () => {
    it('a curve counts its largest value times its largest multiplier', () => {
        expect(particleReach({
            maxAge: 2,
            speed: line(0, 10, [0.3, 1.6, 0.6, 1]), // overshoots past 10
            speedVariance: { min: 0.5, max: 1.5 },
            scaleX: curve({ t: 0, v: 0 }, { t: 0.5, v: 3 }, { t: 1, v: 0 }),
            scaleVariance: { max: 2 },
            width: 4, height: 4,
            spawn: { radius: 20 },
        })).toBeCloseTo(20 + 2 * line(0, 10, [0.3, 1.6, 0.6, 1]).max * 1.5 + 4 * 3 * 2 * 0.5, 6);
    });

    it('left-out pairs use the particle defaults (scale 1, speed 0)', () => {
        expect(particleReach({ maxAge: 1, width: 10, height: 6 })).toBe(5);
    });
});
