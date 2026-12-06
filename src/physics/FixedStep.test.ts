import { describe, expect, it } from 'vitest';
import { PhysicsConfig } from '../config/PhysicsConfig';
import { FixedStepClock, lerpPose, type Pose } from './FixedStep';

const { hz, maxSubSteps, snapMs } = PhysicsConfig.Step;
const STEP = 1 / hz;
const clock = () => new FixedStepClock(STEP, maxSubSteps, snapMs / 1000);

/** Seeded jitter in [-amp, +amp] (deterministic: no Math.random in tests). */
function jitter(seed: number, amp: number) {
    let s = seed;
    return () => {
        s = (s * 1664525 + 1013904223) % 4294967296;
        return (s / 4294967296 * 2 - 1) * amp;
    };
}

/** Steps per frame for `frames` frames of `frameSeconds` (+ optional jitter). */
function run(c: FixedStepClock, frames: number, frameSeconds: number, noise: () => number = () => 0): number[] {
    const out: number[] = [];
    for (let i = 0; i < frames; i++) out.push(c.advance(frameSeconds + noise()));
    return out;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe('FixedStepClock', () => {
    it('60 Hz with ±0.3 ms rAF jitter runs exactly one step every frame (snap)', () => {
        const steps = run(clock(), 600, 1 / 60, jitter(7, 0.0003));
        expect(steps.every(n => n === 1)).toBe(true);
    });

    it('without the snap the same jitter gives 0- and 2-step frames (why it exists)', () => {
        const steps = run(new FixedStepClock(STEP, maxSubSteps, 0), 600, 1 / 60, jitter(7, 0.0003));
        expect(steps.some(n => n !== 1)).toBe(true);
        expect(sum(steps)).toBeGreaterThanOrEqual(599);
    });

    it('30 Hz runs two steps per frame', () => {
        expect(run(clock(), 60, 1 / 30).every(n => n === 2)).toBe(true);
    });

    it('a second of play at any refresh rate runs the same 60 steps', () => {
        for (const rate of [30, 50, 60, 75, 90, 120, 144, 165, 240]) {
            const steps = run(clock(), rate, 1 / rate);
            expect(sum(steps), `${rate} Hz`).toBe(60);
            expect(Math.max(...steps), `${rate} Hz`).toBeLessThanOrEqual(Math.ceil(60 / rate));
        }
    });

    it('50 fps (the iPad) mixes 1- and 2-step frames', () => {
        const steps = run(clock(), 50, 1 / 50);
        expect(new Set(steps)).toEqual(new Set([1, 2]));
    });

    it('a 100 ms hitch is clamped to maxSubSteps and the excess whole steps are dropped', () => {
        const c = clock();
        expect(c.advance(0.1)).toBe(maxSubSteps);
        expect(c.alpha).toBeLessThan(1);
        expect(c.advance(1 / 60)).toBe(1); // no backlog carried into the next frame
    });

    it('alpha is the leftover fraction of a step and stays in [0, 1)', () => {
        const c = clock();
        expect(c.advance(STEP * 0.25)).toBe(0);
        expect(c.alpha).toBeCloseTo(0.25, 9);
        expect(c.advance(STEP)).toBe(1);
        expect(c.alpha).toBeCloseTo(0.25, 9);
        for (const n of run(c, 500, 1 / 144)) expect(n).toBeLessThanOrEqual(1);
        expect(c.alpha).toBeGreaterThanOrEqual(0);
        expect(c.alpha).toBeLessThan(1);
    });

    it('reset drops the accumulated time', () => {
        const c = clock();
        c.advance(STEP * 0.9);
        c.reset();
        expect(c.alpha).toBe(0);
        expect(c.advance(STEP * 0.5)).toBe(0);
    });

    it('ignores a negative or zero frame time', () => {
        const c = clock();
        expect(c.advance(0)).toBe(0);
        expect(c.advance(-1)).toBe(0);
        expect(c.alpha).toBe(0);
    });
});

describe('lerpPose', () => {
    it('blends position and angle into the given object', () => {
        const out: Pose = { x: 0, y: 0, angle: 0 };
        const r = lerpPose({ x: 0, y: 10, angle: 1 }, { x: 4, y: 6, angle: 3 }, 0.25, out);
        expect(r).toBe(out);
        expect(out).toEqual({ x: 1, y: 9, angle: 1.5 });
    });
    it('t = 0 is the previous pose and t = 1 the latest', () => {
        const a = { x: 1, y: 2, angle: 7 }, b = { x: 3, y: 5, angle: 9 };
        expect(lerpPose(a, b, 0, { x: 0, y: 0, angle: 0 })).toEqual(a);
        expect(lerpPose(a, b, 1, { x: 0, y: 0, angle: 0 })).toEqual(b);
    });
});
