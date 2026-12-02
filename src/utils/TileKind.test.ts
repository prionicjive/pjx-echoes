import { describe, expect, it } from 'vitest';
import { TileKind, isSolid } from './TileKind';

describe('TileKind', () => {
    it('keeps the historical grid values (0 = open, 1 = wall)', () => {
        expect(TileKind).toEqual({ Open: 0, Wall: 1 });
    });
    it('isSolid is true for walls only', () => {
        expect(isSolid(TileKind.Wall)).toBe(true);
        expect(isSolid(TileKind.Open)).toBe(false);
    });
});
