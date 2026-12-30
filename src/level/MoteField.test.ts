import { describe, expect, it } from 'vitest';
import type { MotePull } from '../config/MotesConfig';
import { SpatialGrid } from '../utils/SpatialGrid';
import { MoteField } from './MoteField';

const PULL: MotePull = { reach: 1.5, speed: 2.5 };
const ORB = 0.48;
const DT = 1 / 60;
const field = (motes: number[], walls: ConstructorParameters<typeof SpatialGrid>[0] = []) =>
    new MoteField(new Float32Array(motes), new SpatialGrid(walls, 4), ORB);
const run = (f: MoteField, seconds: number, x = 0, y = 0, pull: MotePull | null = PULL) => {
    for (let t = 0; t < seconds; t += DT) f.update(DT, x, y, pull);
};

describe('MoteField', () => {
    it('leaves motes out of reach alone and reports nothing to upload', () => {
        const f = field([PULL.reach + 0.01, 0]);
        expect(f.update(DT, 0, 0, PULL)).toBe(false);
        expect(f.positions[0]).toBeCloseTo(PULL.reach + 0.01);
    });

    it('draws a near mote in more firmly than a far one', () => {
        const f = field([0.8, 0, 0, 1.3]);
        expect(f.update(DT, 0, 0, PULL)).toBe(true);
        const near = 0.8 - f.positions[0];
        const far = 1.3 - f.positions[3];
        expect(far).toBeGreaterThan(0);
        expect(near).toBeGreaterThan(far * 2);
    });

    it('pulls from farther and faster when stronger', () => {
        const moved = (pull: MotePull) => {
            const f = field([1.2, 0, 2, 0]);
            f.update(DT, 0, 0, pull);
            return [1.2 - f.positions[0], 2 - f.positions[2]];
        };
        const [weak, strong] = [moved(PULL), moved({ reach: 2.4, speed: 8 })];
        expect(strong[0]).toBeGreaterThan(weak[0]);
        expect(weak[1]).toBe(0);
        expect(strong[1]).toBeGreaterThan(0);
    });

    it('collects a mote once, and then it stays gone', () => {
        const f = field([0.9, 0, 5, 5]);
        run(f, 2);
        expect(f.collected).toBe(1);
        expect(f.total).toBe(2);
        expect(f.positions[0]).toBeLessThan(-1000);
        expect(f.update(DT, 0, 0, PULL)).toBe(false);
        run(f, 1);
        expect(f.collected).toBe(1);
    });

    it('keeps a caught mote with an orb that races on', () => {
        const f = field([0.3, 0]);
        f.update(DT, 0, 0, PULL);
        f.update(DT, 3, 0, PULL);
        expect(Math.abs(f.positions[0] - 3)).toBeLessThan(ORB);
        expect(f.collected).toBe(1);
    });

    it('never pulls a mote through rock', () => {
        const f = field([1, 0], [{ a: { x: 0.7, y: -2 }, b: { x: 0.7, y: 2 } }]);
        run(f, 1);
        expect(f.positions[0]).toBe(1);
        expect(f.collected).toBe(0);
    });

    it('stops pulling when told to, but finishes the motes it caught', () => {
        const f = field([0.3, 0, 0.9, 0]);
        f.update(DT, 0, 0, PULL);
        const waiting = f.positions[2];
        run(f, 1, 0, 0, null);
        expect(f.positions[0]).toBeLessThan(-1000);
        expect(f.positions[2]).toBe(waiting);
    });
});
