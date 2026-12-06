import { describe, expect, it } from 'vitest';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { TileKind, type TileMap } from '../utils/TileKind';
import { edgesInCircle, nearestEdge, pingAlpha, pingExpired, revealStretches, shouldMerge, wallRunRanges } from './EdgeReveal';
import { buildLidarSurface, openNormal, paramOnEdge } from './LidarSurface';

const grid = (...rows: string[]): TileMap => rows.map(r => [...r].map(c => (c === '#' ? TileKind.Wall : TileKind.Open)));
const OPTS = { tileSize: 1, cornerRadius: 0.4, chordsPerQuarter: 4 };

// A 12 x 8 room (open x 1..13, y 1..9) with a 2 x 2 pillar (x 6..8, y 4..6): the room boundary has only inside
// corners (seen from the room), the pillar only outside ones.
const ROOM = grid(
    '##############',
    '#............#',
    '#............#',
    '#............#',
    '#.....##.....#',
    '#.....##.....#',
    '#............#',
    '#............#',
    '#............#',
    '##############',
);
const contours = buildCaveContours(ROOM, OPTS);
const surface = buildLidarSurface(contours);
const segs = surface.collision.segments;
const REACH = 3;

/** Loops by length: the room boundary is the longest, the pillar the shortest. */
const loopsByLength = [...surface.loopLength.keys()].sort((a, b) => surface.loopLength[a] - surface.loopLength[b]);
const PILLAR = loopsByLength[0];
const ROOM_LOOP = loopsByLength[loopsByLength.length - 1];

const total = (out: number[]) => { let t = 0; for (let i = 0; i < out.length; i += 2) t += out[i + 1] - out[i]; return t; };
const covers = (out: number[], p: number) => { for (let i = 0; i < out.length; i += 2) if (p >= out[i] && p <= out[i + 1]) return true; return false; };

/** A Sentry (radius 0.25) touching the wall at (x, y): the hit edge, and the centre 0.25 m out on the open side. */
function hitAt(x: number, y: number) {
    const e = nearestEdge(surface.collision, x, y, 0.5, []);
    expect(e).toBeGreaterThanOrEqual(0);
    const n = openNormal(surface, e, { x: 0, y: 0 });
    return { e, x, y, ox: x + n.x * 0.25, oy: y + n.y * 0.25 };
}

function run(h: ReturnType<typeof hitAt>, reach = REACH, centre = { x: h.ox, y: h.oy }) {
    const out: number[] = [];
    const count = wallRunRanges(surface, h.e, h.x, h.y, centre.x, centre.y, reach, out);
    expect(out.length).toBe(count * 2);
    return out;
}

describe('nearestEdge', () => {
    it('finds the wall a Sentry touched from a point just off it', () => {
        const e = nearestEdge(surface.collision, 7, 1.1, 0.5, []);
        expect(e).toBeGreaterThanOrEqual(0);
        expect(surface.edgeLoop[e]).toBe(ROOM_LOOP);
        expect(Math.abs(segs[e].a.y - 1)).toBeLessThan(1e-9); // the top wall's straight run
    });

    it('agrees with a linear scan (grid: null)', () => {
        const linear = { segments: segs, grid: null };
        for (const [x, y] of [[7, 1.1], [3, 8.9], [7, 3.9], [8.1, 5]]) {
            expect(nearestEdge(linear, x, y, 0.5, [])).toBe(nearestEdge(surface.collision, x, y, 0.5, []));
        }
    });

    it('returns -1 when no wall is within maxDist', () => {
        expect(nearestEdge(surface.collision, 3, 2.5, 0.4, [])).toBe(-1); // open floor
    });
});

describe('wallRunRanges: the continuous wall a Sentry hit', () => {
    it('along a straight wall: reach either side of the hit', () => {
        const h = hitAt(7, 1);
        const out = run(h);
        expect(total(out)).toBeCloseTo(2 * REACH, 9);
        const c = paramOnEdge(surface, h.e, h.x, h.y);
        expect(covers(out, c)).toBe(true);
    });

    it('carries on round an inside corner (the wall still faces the Sentry)', () => {
        const h = hitAt(2, 1); // 1 m from the room's top-left corner
        expect(total(run(h))).toBeCloseTo(2 * REACH, 9);
    });

    it('stops at an outside corner where the wall turns away from the Sentry', () => {
        const h = hitAt(7, 4); // middle of the pillar's top face
        const out = run(h);
        expect(surface.edgeLoop[h.e]).toBe(PILLAR);
        const lit = total(out);
        // The whole top face, a little way round each rounded corner, and nothing like 2 x reach
        expect(lit).toBeGreaterThan(1.2);
        expect(lit).toBeLessThan(1.2 + 2 * (Math.PI / 2) * 0.4);
        // The pillar's bottom face (behind it) stays dark
        const bottom = nearestEdge(surface.collision, 7, 6, 0.5, []);
        expect(covers(out, paramOnEdge(surface, bottom, 7, 6))).toBe(false);
        // Its side faces (turned 90 degrees away) stay dark
        const side = nearestEdge(surface.collision, 8, 5, 0.5, []);
        expect(covers(out, paramOnEdge(surface, side, 8, 5))).toBe(false);
    });

    it('lights at least the hit edge, even with the Sentry centre behind it', () => {
        const h = hitAt(7, 4);
        const out = run(h, REACH, { x: 7, y: 5 }); // inside the pillar
        expect(total(out)).toBeCloseTo(surface.edgeLength[h.e], 9);
    });

    it('the whole loop when the run goes all the way round', () => {
        const h = hitAt(7, 1);
        expect(run(h, 1000)).toEqual([0, surface.loopLength[ROOM_LOOP]]);
    });

    it('splits a run that crosses the loop start into two non-wrapping pairs', () => {
        const e = surface.loopStart[ROOM_LOOP];
        const { a } = segs[e];
        const n = openNormal(surface, e, { x: 0, y: 0 });
        const out: number[] = [];
        expect(wallRunRanges(surface, e, a.x, a.y, a.x + n.x * 0.25, a.y + n.y * 0.25, 0.5, out)).toBe(2);
        const L = surface.loopLength[ROOM_LOOP];
        expect(out[1]).toBeCloseTo(L, 9);
        expect(out[2]).toBe(0);
        expect(total(out)).toBeCloseTo(1, 9);
        for (const v of out) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(L);
        }
    });

    it('appends nothing for a non-positive reach', () => {
        const h = hitAt(7, 1);
        expect(run(h, 0)).toEqual([]);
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

describe('edgesInCircle: every wall within a radius, through rock', () => {
    const circle = (cx: number, cy: number, r: number, collision = surface.collision) => {
        const out: number[] = [];
        const count = edgesInCircle({ ...surface, collision }, cx, cy, r, out, []);
        expect(out.length).toBe(count * 3);
        return out;
    };
    const ofLoop = (out: number[], k: number) => {
        const triples: [number, number][] = [];
        for (let i = 0; i < out.length; i += 3) if (out[i] === k) triples.push([out[i + 1], out[i + 2]]);
        return triples;
    };
    const coversTriple = (out: number[], k: number, p: number) => {
        const L = surface.loopLength[k];
        return ofLoop(out, k).some(([from, len]) => (p >= from && p <= from + len) || (p + L >= from && p + L <= from + len));
    };

    it('takes a whole loop inside the circle as one range', () => {
        const out = circle(7, 5, 3);
        expect(out).toEqual([PILLAR, 0, surface.loopLength[PILLAR]]);
    });

    it('cuts a straight wall at the circle: 2 * sqrt(R^2 - d^2)', () => {
        const room = ofLoop(circle(7, 3, 2.5), ROOM_LOOP);
        expect(room).toHaveLength(1);
        expect(room[0][1]).toBeCloseTo(2 * Math.sqrt(2.5 ** 2 - 2 ** 2), 9);
    });

    it('includes walls behind rock (the far face of the pillar)', () => {
        const out = circle(7, 3, 3.5);
        const bottom = nearestEdge(surface.collision, 7, 6, 0.5, []);
        expect(coversTriple(out, PILLAR, paramOnEdge(surface, bottom, 7, 6))).toBe(true);
    });

    it('merges a run round a rounded corner into one range', () => {
        const room = ofLoop(circle(2, 2, 1.5), ROOM_LOOP);
        expect(room).toHaveLength(1);
        expect(room[0][1]).toBeGreaterThan(2);
    });

    it('joins a run across the loop start into one wrapping range', () => {
        const e = surface.loopStart[ROOM_LOOP];
        const { a } = segs[e];
        const n = openNormal(surface, e, { x: 0, y: 0 });
        const room = ofLoop(circle(a.x + n.x * 0.5, a.y + n.y * 0.5, 1.2), ROOM_LOOP);
        expect(room).toHaveLength(1);
        const L = surface.loopLength[ROOM_LOOP];
        expect(room[0][0]).toBeGreaterThan(L / 2);
        expect(room[0][0] + room[0][1]).toBeGreaterThan(L);
    });

    it('agrees with a linear scan (grid: null)', () => {
        const linear = { segments: segs, grid: null };
        for (const [x, y, r] of [[7, 3, 2.5], [2, 2, 1.5], [7, 5, 3], [10, 7, 4]]) {
            expect(circle(x, y, r, linear)).toEqual(circle(x, y, r));
        }
    });

    it('appends nothing for a non-positive radius or open floor', () => {
        expect(circle(7, 3, 0)).toEqual([]);
        expect(circle(3, 2.5, 0.4)).toEqual([]);
    });
});

describe('revealStretches', () => {
    it('cuts ranges into short pieces, ascending by nearest distance, summing to the ranges', () => {
        const ranges: number[] = [];
        const count = edgesInCircle(surface, 7, 3, 2.5, ranges, []);
        const stretches = revealStretches(surface, ranges, count, 7, 3, 0.5);
        let total = 0;
        for (let r = 0; r < count; r++) total += ranges[r * 3 + 2];
        expect(stretches.reduce((sum, st) => sum + st.length, 0)).toBeCloseTo(total, 9);
        for (let i = 0; i < stretches.length; i++) {
            expect(stretches[i].length).toBeLessThanOrEqual(0.5 + 1e-9);
            expect(stretches[i].triggerRadius).toBeLessThanOrEqual(2.5 + 1e-9);
            if (i > 0) expect(stretches[i].triggerRadius).toBeGreaterThanOrEqual(stretches[i - 1].triggerRadius);
        }
        // The pillar's top face is 1 m straight below the centre
        expect(stretches[0].triggerRadius).toBeCloseTo(1, 9);
        expect(stretches[0].loop).toBe(PILLAR);
    });

    it('keeps a wrapping range whole and within the loop', () => {
        const L = surface.loopLength[ROOM_LOOP];
        const stretches = revealStretches(surface, [ROOM_LOOP, L - 0.3, 0.6], 1, 0, 0, Infinity);
        expect(stretches).toHaveLength(1);
        expect(stretches[0].from).toBeCloseTo(L - 0.3, 9);
        expect(stretches[0].length).toBeCloseTo(0.6, 9);
        expect(Number.isFinite(stretches[0].triggerRadius)).toBe(true);
    });
});
