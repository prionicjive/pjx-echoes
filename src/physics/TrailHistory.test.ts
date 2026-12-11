import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { TrailHistory } from './TrailHistory';

const options = { stepSeconds: 0.5, initialSeconds: 1, incrementSeconds: 0.75, capSeconds: 2 };

function points(trail: TrailHistory, seconds?: number) {
    const out: number[][] = [];
    trail.pointsWithin((x, y, age) => { out.push([x, y, age]); }, seconds);
    return out;
}

describe('TrailHistory', () => {
    it('Sentry pickups lengthen the trail up to the cap (the old maxAge += increment, min cap)', () => {
        const trail = new TrailHistory(options);
        expect(trail.lengthSeconds).toBe(1);
        expect(trail.lengthen()).toBe(1.75);
        expect(trail.lengthen()).toBe(2);
        expect(trail.lengthen()).toBe(2);
    });

    it('holds enough steps for the capped length', () => {
        expect(new TrailHistory(options).capacity).toBe(5);
        const live = new TrailHistory({
            stepSeconds: 1 / Config.Physics.Step.hz, initialSeconds: 1,
            incrementSeconds: Config.Player.particleTrailMaxAgeIncrement, capSeconds: Config.Player.particleTrailMaxAgeCap,
        });
        expect(live.capacity / Config.Physics.Step.hz).toBeGreaterThanOrEqual(Config.Player.particleTrailMaxAgeCap);
    });

    it('gives the points within the trail length, newest first, with their age', () => {
        const trail = new TrailHistory(options);
        expect(points(trail)).toEqual([]);
        expect(trail.latest()).toBeNull();
        for (let i = 1; i <= 4; i++) trail.record(i, -i);
        expect(points(trail)).toEqual([[4, -4, 0], [3, -3, 0.5], [2, -2, 1]]);
        expect(points(trail, 0)).toEqual([[4, -4, 0]]);
        expect(trail.latest()).toEqual({ x: 4, y: -4 });
    });

    it('wraps around and keeps the newest points once full', () => {
        const trail = new TrailHistory(options);
        for (let i = 1; i <= 12; i++) trail.record(i, 0);
        expect(trail.recorded).toBe(5);
        trail.lengthen();
        trail.lengthen();
        expect(points(trail).map(p => p[0])).toEqual([12, 11, 10, 9, 8]);
        expect(points(trail, 100).map(p => p[0])).toEqual([12, 11, 10, 9, 8]);
    });

    it('stops early when the visitor returns true', () => {
        const trail = new TrailHistory(options);
        for (let i = 1; i <= 4; i++) trail.record(i, 0);
        const seen: number[] = [];
        trail.pointsWithin(x => { seen.push(x); return seen.length === 2; });
        expect(seen).toEqual([4, 3]);
    });
});
