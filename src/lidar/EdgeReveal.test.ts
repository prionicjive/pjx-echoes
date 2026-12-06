import { describe, expect, it } from 'vitest';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { TileKind, type TileMap } from '../utils/TileKind';
import { nearestEdge, pingAlpha, pingExpired, revealRanges, shouldMerge } from './EdgeReveal';
import { buildLidarSurface, openNormal, paramOnEdge } from './LidarSurface';

const grid = (...rows: string[]): TileMap => rows.map(r => [...r].map(c => (c === '#' ? TileKind.Wall : TileKind.Open)));
const OPTS = { tileSize: 1, cornerRadius: 0.4, chordsPerQuarter: 4 };

// A room with a pillar: two loops (room boundary and a small pillar)
const ROOM = grid(
    '#########',
    '#.......#',
    '#.......#',
    '#...#...#',
    '#.......#',
    '#.......#',
    '#########',
);
const contours = buildCaveContours(ROOM, OPTS);
const surface = buildLidarSurface(contours);
const segs = surface.collision.segments;

/** The longest edge (a straight wall run), its midpoint and a point just off it on the open side. */
function longestEdge() {
    let e = 0;
    for (let i = 1; i < segs.length; i++) if (surface.edgeLength[i] > surface.edgeLength[e]) e = i;
    const { a, b } = segs[e];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const n = openNormal(surface, e, { x: 0, y: 0 });
    return { e, mid, near: { x: mid.x + n.x * 0.1, y: mid.y + n.y * 0.1 } };
}

describe('nearestEdge', () => {
    it('finds the wall a Sentry touched from a point just off it', () => {
        const { e, near } = longestEdge();
        expect(nearestEdge(surface.collision, near.x, near.y, 0.5, [])).toBe(e);
    });

    it('agrees with a linear scan (grid: null)', () => {
        const { near } = longestEdge();
        const linear = { segments: segs, grid: null };
        expect(nearestEdge(linear, near.x, near.y, 0.5, [])).toBe(nearestEdge(surface.collision, near.x, near.y, 0.5, []));
    });

    it('returns -1 when no wall is within maxDist', () => {
        // Open floor between the room wall and the pillar
        expect(nearestEdge(surface.collision, 2.5, 1.5, 0.2, [])).toBe(-1);
    });

    it('reuses the scratch array', () => {
        const scratch: number[] = [];
        const { near } = longestEdge();
        nearestEdge(surface.collision, near.x, near.y, 0.5, scratch);
        const len = scratch.length;
        nearestEdge(surface.collision, near.x, near.y, 0.5, scratch);
        expect(scratch.length).toBe(len);
    });
});

describe('revealRanges', () => {
    it('lights halfLength either side of the hit, along its loop', () => {
        const { e, mid } = longestEdge();
        const c = paramOnEdge(surface, e, mid.x, mid.y);
        const out: number[] = [];
        expect(revealRanges(surface, e, mid.x, mid.y, 0.75, out)).toBe(1);
        expect(out[0]).toBeCloseTo(c - 0.75, 9);
        expect(out[1]).toBeCloseTo(c + 0.75, 9);
    });

    it('splits a stretch that crosses the loop start into two non-wrapping pairs of the same total length', () => {
        const k = surface.edgeLoop[0];
        const L = surface.loopLength[k];
        const { a } = segs[surface.loopStart[k]]; // the loop's first vertex: arc length 0
        const out: number[] = [];
        expect(revealRanges(surface, surface.loopStart[k], a.x, a.y, 0.5, out)).toBe(2);
        const [f0, t0, f1, t1] = out;
        expect(t0).toBeCloseTo(L, 9);
        expect(f1).toBe(0);
        expect((t0 - f0) + (t1 - f1)).toBeCloseTo(1, 9);
        for (const v of out) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(L);
        }
    });

    it('lights a loop shorter than the stretch whole', () => {
        let pillar = 0; // the shortest loop
        for (let k = 1; k < surface.loopLength.length; k++) if (surface.loopLength[k] < surface.loopLength[pillar]) pillar = k;
        const L = surface.loopLength[pillar];
        const e = surface.loopStart[pillar];
        const out: number[] = [];
        expect(revealRanges(surface, e, segs[e].a.x, segs[e].a.y, L, out)).toBe(1);
        expect(out).toEqual([0, L]);
    });

    it('appends nothing for a non-positive half length', () => {
        const out: number[] = [];
        expect(revealRanges(surface, 0, segs[0].a.x, segs[0].a.y, 0, out)).toBe(0);
        expect(out).toEqual([]);
    });
});

describe('shouldMerge', () => {
    const pings = [{ x: 0, y: 0, age: 0.1 }, { x: 10, y: 0, age: 2 }];
    it('drops a hit near a young ping', () => {
        expect(shouldMerge(pings, 0.5, 0, 0.75, 0.3)).toBe(true);
    });
    it('keeps a hit far from every young ping', () => {
        expect(shouldMerge(pings, 2, 0, 0.75, 0.3)).toBe(false);
    });
    it('ignores old pings, however close', () => {
        expect(shouldMerge(pings, 10, 0, 0.75, 0.3)).toBe(false);
    });
    it('keeps the first hit', () => {
        expect(shouldMerge([], 0, 0, 0.75, 0.3)).toBe(false);
    });
});

describe('pingAlpha / pingExpired', () => {
    it('holds at base, then fades linearly to 0', () => {
        expect(pingAlpha(0, 0.3, 1.8, 0.9)).toBe(0.9);
        expect(pingAlpha(0.29, 0.3, 1.8, 0.9)).toBe(0.9);
        expect(pingAlpha(0.3 + 0.9, 0.3, 1.8, 0.9)).toBeCloseTo(0.45, 9);
        expect(pingAlpha(0.3 + 1.8, 0.3, 1.8, 0.9)).toBe(0);
        expect(pingAlpha(5, 0.3, 1.8, 0.9)).toBe(0);
    });
    it('a zero fade ends at the hold', () => {
        expect(pingAlpha(0.3, 0.3, 0, 0.9)).toBe(0);
    });
    it('expires exactly when the fade reaches 0', () => {
        expect(pingExpired(2.09, 0.3, 1.8)).toBe(false);
        expect(pingExpired(2.1, 0.3, 1.8)).toBe(true);
    });
});
