import { describe, expect, it } from 'vitest';
import { MotesConfig } from '../config/MotesConfig';
import { SpatialGrid } from '../utils/SpatialGrid';
import { MoteWake } from './MoteWake';

const DT = 1 / 60;
const EVERYWHERE = { minX: -99, maxX: 99, minY: -99, maxY: 99 };
const REACH = 2;
const { wake: WAKE } = MotesConfig;

/** The orb flies right from x = 0 past motes at `motes`; it stands still for `rest` seconds after. */
const fly = (motes: number[], { seconds = 1, speed = 7, rest = 0, reach = REACH, walls = [] as ConstructorParameters<typeof SpatialGrid>[0] } = {}) => {
    const positions = new Float32Array(motes);
    const wake = new MoteWake(positions, new SpatialGrid(walls, 4));
    let x = 0;
    let moving = false;
    for (let t = 0; t < seconds; t += DT) moving = wake.update(DT, x += speed * DT, 0, reach, EVERYWHERE);
    for (let t = 0; t < rest; t += DT) moving = wake.update(DT, x, 0, reach, EVERYWHERE);
    return { positions, moving };
};

describe('MoteWake', () => {
    it('leaves motes alone while the orb is still', () => {
        const { positions, moving } = fly([1, 2, 2.5, 0], { speed: 0 });
        expect(moving).toBe(false);
        expect([...positions]).toEqual([1, 2, 2.5, 0]);
    });

    it('pushes motes beside its path away, to both sides', () => {
        // Each curls its own way, so look at a row of them
        const row = (y: number) => {
            const { positions } = fly(Array.from({ length: 20 }, (_, i) => [2 + i * 0.1, y]).flat());
            return positions.filter((_, i) => i % 2 === 1).reduce((sum, v) => sum + v, 0) / 20;
        };
        expect(row(REACH + 0.3)).toBeGreaterThan(REACH + 0.45);
        expect(row(-REACH - 0.3)).toBeLessThan(-REACH - 0.45);
    });

    it('moves nothing farther out', () => {
        const far = Math.fround(REACH + WAKE.width + 0.1);
        expect([...fly([3, far, 3, -far]).positions]).toEqual([3, far, 3, -far]);
    });

    it('leaves motes close in to the pull', () => {
        const near = Math.fround(REACH * WAKE.from * 0.5);
        expect([...fly([0.5, near], { seconds: 0.1 }).positions]).toEqual([0.5, near]);
    });

    it('lets motes coast on, then come to rest', () => {
        const mote = [3, REACH + 0.3];
        const passed = fly(mote).positions[1];
        expect(fly(mote, { rest: 0.5 }).positions[1]).not.toBe(passed);
        expect(fly(mote, { rest: WAKE.coast * 6 }).moving).toBe(false);
    });

    it('pushes harder the faster the orb flies', () => {
        const moved = (speed: number) => fly([1.5, REACH + 0.3], { speed, seconds: 3 / speed }).positions[1];
        expect(moved(7)).toBeGreaterThan(moved(2));
    });

    it('never pushes through rock, nor motes into it', () => {
        const rock = REACH + 0.6;
        const { positions } = fly([3, REACH + 0.3, 3, rock + 0.2], { rest: 3, walls: [{ a: { x: -20, y: rock }, b: { x: 30, y: rock } }] });
        expect(positions[1]).toBeLessThan(rock);
        expect(positions[3]).toBe(Math.fround(rock + 0.2));
    });
});
