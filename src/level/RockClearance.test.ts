import { describe, expect, it } from 'vitest';
import { SpatialGrid } from '../utils/SpatialGrid';
import { RockClearance } from './RockClearance';

describe('RockClearance', () => {
    const rock = new RockClearance(new SpatialGrid([{ a: { x: 5, y: -10 }, b: { x: 5, y: 10 } }, { a: { x: -9, y: -10 }, b: { x: -9, y: 10 } }], 4));

    it('never calls a spot clear with rock inside the distance', () => {
        for (let x = 3; x < 7; x += 0.07) for (const distance of [0.1, 0.4, 0.9]) {
            if (Math.abs(x - 5) <= distance) expect(rock.isClear(x, 0.3, distance), `${x} ${distance}`).toBe(false);
        }
    });

    it('knows open air', () => {
        expect(rock.isClear(0, 0, 1)).toBe(true);
        expect(rock.isClear(4, 0, 0.3)).toBe(true);
    });
});
