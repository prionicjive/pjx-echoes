import { describe, expect, it } from 'vitest';
import { MovementConfig } from '../config/MovementConfig';
import { flickSpeedMetersPerSecond, GestureRecognizer } from './GestureRecognizer';

const rule = MovementConfig.Gesture.Flick;
const at = (x: number, y: number, time: number) => ({ x, y, time });

describe('GestureRecognizer.detectFlick (#253)', () => {
    it('reads a quick flick that the 120 ms release window misses, from its whole vector', () => {
        // 120 px in 150 ms, slowing as the finger lifts: the old reading needed 100 px inside the last 120 ms
        const history = [at(0, 0, 0), at(60, 0, 50), at(100, 0, 100), at(120, 0, 150)];
        expect(GestureRecognizer.detectSwipe(history.filter(p => p.time >= 30), 100, 750)).toBeNull();
        const flick = GestureRecognizer.detectFlick(history[0], history[3], rule);
        expect(flick?.direction).toEqual({ x: 1, y: 0 });
        expect(flick?.speedPixelsPerSecond).toBeCloseTo(800);
    });

    it('takes the general direction, not the last wobble', () => {
        const flick = GestureRecognizer.detectFlick(at(0, 0, 0), at(60, 80, 120), rule);
        expect(flick?.direction.x).toBeCloseTo(0.6);
        expect(flick?.direction.y).toBeCloseTo(0.8);
    });

    it('leaves taps, slow nudges and drags alone', () => {
        expect(GestureRecognizer.detectFlick(at(0, 0, 0), at(10, 0, 80), rule)).toBeNull(); // tap-sized
        expect(GestureRecognizer.detectFlick(at(0, 0, 0), at(40, 0, 240), rule)).toBeNull(); // 167 px/s nudge
        expect(GestureRecognizer.detectFlick(at(0, 0, 0), at(400, 0, 600), rule)).toBeNull(); // a drag
    });

    it('never stays under the tap distance', () => {
        expect(rule.minDistancePx).toBeGreaterThan(MovementConfig.Gesture.tapMaxDistancePx);
    });

    it('counts a single-frame touch as one frame long', () => {
        const flick = GestureRecognizer.detectFlick(at(0, 0, 0), at(50, 0, 1), rule);
        expect(flick?.speedPixelsPerSecond).toBeCloseTo(3000);
    });
});

describe('flickSpeedMetersPerSecond (#253)', () => {
    const curve = MovementConfig.Gesture;
    const masked = (pxPerSecond: number) => flickSpeedMetersPerSecond(pxPerSecond / (16 * 1.8), curve);

    it('makes force read: light flicks slow, ordinary ones brisk, hard ones at the cap', () => {
        expect(masked(500)).toBeGreaterThan(1.5);
        expect(masked(500)).toBeLessThan(3);
        expect(masked(1000)).toBeGreaterThan(3.5);
        expect(masked(1000)).toBeLessThan(MovementConfig.maxSpeed);
        expect(masked(2000)).toBeGreaterThanOrEqual(MovementConfig.maxSpeed);
    });

    it('is zero for no movement', () => {
        expect(flickSpeedMetersPerSecond(0, curve)).toBe(0);
    });
});
