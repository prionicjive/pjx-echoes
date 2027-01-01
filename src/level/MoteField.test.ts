import { describe, expect, it } from 'vitest';
import { MotesConfig } from '../config/MotesConfig';
import { SpatialGrid } from '../utils/SpatialGrid';
import { MoteField, moteReach } from './MoteField';

const REACH: number = MotesConfig.pullReach;
const ORB = 0.48;
const DT = 1 / 60;
const field = (motes: number[], walls: ConstructorParameters<typeof SpatialGrid>[0] = []) =>
    new MoteField(new Float32Array(motes), new SpatialGrid(walls, 4), ORB);
const run = (f: MoteField, seconds: number, x = 0, y = 0, reach = REACH) => {
    for (let t = 0; t < seconds; t += DT) f.update(DT, x, y, reach);
};

describe('MoteField', () => {
    it('leaves motes out of reach alone and reports nothing to upload', () => {
        const f = field([MotesConfig.pullReach + 0.01, 0]);
        expect(f.update(DT, 0, 0, REACH)).toBe(false);
        expect(f.positions[0]).toBeCloseTo(MotesConfig.pullReach + 0.01);
    });

    it('draws a near mote in more firmly than a far one', () => {
        const f = field([0.8, 0, 0, 2.3]);
        expect(f.update(DT, 0, 0, REACH)).toBe(true);
        const near = 0.8 - f.positions[0];
        const far = 2.3 - f.positions[3];
        expect(far).toBeGreaterThan(0);
        expect(near).toBeGreaterThan(far * 2);
    });

    it('collects a mote once, and then it stays gone', () => {
        const f = field([0.9, 0, 5, 5]);
        run(f, 2);
        expect(f.collected).toBe(1);
        expect(f.total).toBe(2);
        expect(f.positions[0]).toBeLessThan(-1000);
        expect(f.update(DT, 0, 0, REACH)).toBe(false);
        run(f, 1);
        expect(f.collected).toBe(1);
    });

    it('keeps a caught mote with an orb that races on', () => {
        const f = field([0.3, 0]);
        f.update(DT, 0, 0, REACH);
        f.update(DT, 3, 0, REACH);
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
        f.update(DT, 0, 0, REACH);
        const waiting = f.positions[2];
        run(f, 1, 0, 0, 0);
        expect(f.positions[0]).toBeLessThan(-1000);
        expect(f.positions[2]).toBe(waiting);
    });

    it('stirs motes near a moving orb, but never through rock', () => {
        const rock = 2.5;
        const motes = Array.from({ length: 400 }, (_, i) => [(i % 40) * 0.25, 1 + Math.floor(i / 40) * 0.14]).flat();
        const f = field(motes, [{ a: { x: -20, y: rock }, b: { x: 30, y: rock } }]);
        let moved = false;
        for (let i = 0; i < 180; i++) moved = f.stir(DT, i * 0.1, 0, REACH) || moved;
        expect(moved).toBe(true);
        for (let i = 1; i < f.positions.length; i += 2) expect(f.positions[i]).toBeLessThan(rock);
    });

    it('reaches less far in a small light, so some motes stay in view', () => {
        expect(moteReach(9)).toBe(MotesConfig.pullReach);
        expect(moteReach(2)).toBeCloseTo(2 * MotesConfig.pullLightShare);
        const f = field([1.5, 0]);
        run(f, 5, 0, 0, moteReach(2));
        expect(f.positions[0]).toBe(1.5);
    });

    it('collects the same motes on a long flight when it only looks around the screen', () => {
        const row = Array.from({ length: 300 }, (_, i) => [i * 0.3, ((i * 7) % 11) * 0.4 - 2]).flat();
        const fly = (half: number) => {
            const f = field(row);
            for (let x = 0; x < 80; x += 7 * DT) {
                f.stir(DT, x, 0, REACH, { minX: x - half, maxX: x + half, minY: -half, maxY: half });
                f.update(DT, x, 0, REACH);
            }
            return f.collected;
        };
        expect(fly(1000)).toBeGreaterThan(50);
        expect(fly(8)).toBe(fly(1000));
    });
});
