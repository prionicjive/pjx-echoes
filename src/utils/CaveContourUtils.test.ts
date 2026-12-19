import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TutorialConfig } from '../config/TutorialConfig.ts';
import { ContourConfig } from '../config/ContourConfig';
import { parseAsciiRoom } from '../level/AsciiRoom';
import { buildCave } from '../testing/caves';
import { buildCaveContours, type ContourOptions } from './CaveContourUtils';
import type { Point, Segment } from './types';
import { createMergedEdgesFromTilemap } from '../testing/blockyEdges';
import { TileKind, isSolid, type TileMap } from './TileKind';

beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const OPTS: ContourOptions = { tileSize: 1, ...ContourConfig };
const BLOCKY: ContourOptions = { tileSize: 1, cornerRadius: 0, chordsPerQuarter: 4 };
const SWEEP_SEEDS = Array.from({ length: 6 }, (_, i) => `sweep-${i}`);

/** Parses '#' = wall, '.' = open rows into a grid. */
const g = (...rows: string[]): TileMap => rows.map(r => [...r].map(c => (c === '#' ? TileKind.Wall : TileKind.Open)));

const k = (p: Point) => `${p.x.toFixed(6)},${p.y.toFixed(6)}`;

function segmentsIntersectProperly(s: Segment, t: Segment): boolean {
    const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const d1 = cross(t.a, t.b, s.a), d2 = cross(t.a, t.b, s.b), d3 = cross(s.a, s.b, t.a), d4 = cross(s.a, s.b, t.b);
    const e = 1e-9;
    return ((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e));
}

/** Core invariants every contour set must satisfy. */
function assertInvariants(grid: TileMap, opts: ContourOptions, label: string) {
    const geo = buildCaveContours(grid, opts);
    const { edges } = geo;

    // Non-degenerate, no duplicates
    const seen = new Set<string>();
    for (const e of edges) {
        expect(Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y), `${label}: zero-length edge`).toBeGreaterThan(1e-9);
        const id = `${k(e.a)}>${k(e.b)}`, rid = `${k(e.b)}>${k(e.a)}`;
        expect(seen.has(id) || seen.has(rid), `${label}: duplicate edge ${id}`).toBe(false);
        seen.add(id);
    }

    // Each loop is closed: consecutive edges share endpoints, last returns to first
    const lenOf = (loop: typeof geo.loops[number]) => loop.pieces.reduce((n, p) => n + (p.kind === 'line' ? 1 : Math.max(1, Math.floor(opts.chordsPerQuarter))), 0);
    let offset = 0;
    for (const loop of geo.loops) {
        const n = lenOf(loop);
        const slice = edges.slice(offset, offset + n);
        offset += n;
        expect(slice.length).toBeGreaterThanOrEqual(3);
        for (let i = 0; i < slice.length; i++) {
            expect(k(slice[i].b), `${label}: loop gap`).toBe(k(slice[(i + 1) % slice.length].a));
        }
    }
    expect(offset).toBe(edges.length);

    // Every vertex has degree exactly 2 (simple closed curves)
    const degree = new Map<string, number>();
    for (const e of edges) for (const p of [e.a, e.b]) degree.set(k(p), (degree.get(k(p)) ?? 0) + 1);
    for (const [pt, d] of degree) expect(d, `${label}: degree at ${pt}`).toBe(2);

    // Wall is on the right of travel (y-down): sample just right of each edge midpoint
    const h = grid.length, w = grid[0].length;
    const wallAt = (x: number, y: number) => {
        const tx = Math.floor(x / opts.tileSize), ty = Math.floor(y / opts.tileSize);
        return tx < 0 || ty < 0 || tx >= w || ty >= h || isSolid(grid[ty][tx]);
    };
    for (const e of edges) {
        if (e.a.x !== e.b.x && e.a.y !== e.b.y) continue; // arc chords cut across their tile; only straight spans map to the grid
        const dx = e.b.x - e.a.x, dy = e.b.y - e.a.y, len = Math.hypot(dx, dy);
        const mx = (e.a.x + e.b.x) / 2, my = (e.a.y + e.b.y) / 2;
        const off = 0.01 * opts.tileSize;
        const rx = mx + (-dy / len) * off, ry = my + (dx / len) * off;
        const lx = mx - (-dy / len) * off, ly = my - (dx / len) * off;
        expect(wallAt(rx, ry) && !wallAt(lx, ly), `${label}: winding at ${k(e.a)}`).toBe(true);
    }
    return geo;
}

function assertNoSelfIntersections(edges: Segment[], label: string) {
    for (let i = 0; i < edges.length; i++)
        for (let j = i + 1; j < edges.length; j++)
            if (segmentsIntersectProperly(edges[i], edges[j])) throw new Error(`${label}: edges ${i} and ${j} cross`);
}

describe('hand-crafted grids', () => {
    const cases: Record<string, TileMap> = {
        'single room': g('#####', '#...#', '#...#', '#...#', '#####'),
        'pillar': g('#####', '#...#', '#.#.#', '#...#', '#####'),
        'L-bend': g('#####', '#.###', '#.###', '#...#', '#####'),
        '1-tile corridor': g('#######', '#.....#', '#######'),
        'dead end': g('####', '#..#', '####'),
        'single open tile': g('###', '#.#', '###'),
        'open touching borders': g('..', '..'),
        'checkerboard': g('#.#.', '.#.#', '#.#.', '.#.#'),
        'bottom-right open': g('###', '#..', '#..'),
    };
    for (const [name, grid] of Object.entries(cases)) {
        it(`${name}: closed, simple, consistent winding`, () => {
            const geo = assertInvariants(grid, OPTS, name);
            assertNoSelfIntersections(geo.edges, name);
            // A blocky outline pinches at saddles (degree-4 vertices), so only check it where no saddle exists.
            if (name !== 'checkerboard') assertInvariants(grid, BLOCKY, `${name} (blocky)`);
        });
    }

    it('single open tile is one loop of 4 arcs (no straights at r=0.5)', () => {
        const geo = buildCaveContours(g('###', '#.#', '###'), { tileSize: 1, cornerRadius: 0.5, chordsPerQuarter: 4 });
        expect(geo.stats).toEqual({ loopCount: 1, lineCount: 0, arcCount: 4, edgeCount: 16 });
    });

    it('single room merges straight runs: 4 lines + 4 arcs', () => {
        const geo = buildCaveContours(cases['single room'], OPTS);
        expect(geo.stats.loopCount).toBe(1);
        expect(geo.stats.lineCount).toBe(4);
        expect(geo.stats.arcCount).toBe(4);
        expect(geo.stats.edgeCount).toBe(4 + 4 * OPTS.chordsPerQuarter);
    });

    it('pillar yields an outer loop and a hole loop with opposite orientation', () => {
        const geo = buildCaveContours(cases['pillar'], OPTS);
        expect(geo.stats.loopCount).toBe(2);
        const [a, b] = geo.loops.map(l => Math.sign(l.signedArea));
        expect(a).not.toBe(b);
    });

    it('diagonal saddle keeps walls connected: two separate loops', () => {
        const geo = buildCaveContours(g('####', '#.##', '##.#', '####'), OPTS);
        expect(geo.stats.loopCount).toBe(2);
        assertNoSelfIntersections(geo.edges, 'saddle');
    });

    it('both saddle orientations behave the same', () => {
        expect(buildCaveContours(g('####', '##.#', '#.##', '####'), OPTS).stats.loopCount).toBe(2);
    });

    it('closes the bottom and right map borders (blocky edges do not)', () => {
        const grid = cases['bottom-right open'];
        const geo = assertInvariants(grid, OPTS, 'bottom-right');
        const maxX = Math.max(...geo.edges.flatMap(e => [e.a.x, e.b.x]));
        expect(maxX).toBe(3);
    });

    it('cornerRadius 0 reproduces the blocky outline (corner count)', () => {
        const geo = buildCaveContours(cases['L-bend'], BLOCKY);
        expect(geo.stats.arcCount).toBe(0);
        expect(geo.edges.every(e => e.a.x === e.b.x || e.a.y === e.b.y)).toBe(true);
    });

    it('scales with tileSize', () => {
        const a = buildCaveContours(cases['L-bend'], { ...OPTS, tileSize: 1 });
        const b = buildCaveContours(cases['L-bend'], { ...OPTS, tileSize: 2 });
        expect(b.edges).toHaveLength(a.edges.length);
        expect(b.edges[3].b.x).toBeCloseTo(a.edges[3].b.x * 2, 9);
    });

    it('arcs are true quarter circles', () => {
        const geo = buildCaveContours(cases['single room'], OPTS);
        for (const l of geo.loops) for (const p of l.pieces) if (p.kind === 'arc') {
            expect(Math.abs(p.endAngle - p.startAngle)).toBeCloseTo(Math.PI / 2, 9);
            expect(Math.hypot(p.a.x - p.center.x, p.a.y - p.center.y)).toBeCloseTo(p.radius, 9);
            expect(Math.hypot(p.b.x - p.center.x, p.b.y - p.center.y)).toBeCloseTo(p.radius, 9);
        }
    });

    it('empty / all-open / all-wall grids yield no contours (all-open is bounded by the map border)', () => {
        expect(buildCaveContours([], OPTS).edges).toEqual([]);
        expect(buildCaveContours(g('###', '###'), OPTS).edges).toEqual([]);
        expect(buildCaveContours(g('..', '..'), OPTS).stats.loopCount).toBe(1);
    });

    it('is deterministic', () => {
        expect(buildCaveContours(cases['pillar'], OPTS)).toEqual(buildCaveContours(cases['pillar'], OPTS));
    });

    describe('pieces and their tessellation', () => {
        /** Each loop's edges walk its pieces in order: a line is one edge from `a` to `b`, an arc's chords run from `a` to `b` on its circle. */
        function assertTessellation(geo: ReturnType<typeof buildCaveContours>) {
            expect(geo.loops.reduce((n, l) => n + l.vertices.length, 0)).toBe(geo.edges.length);
            expect(geo.loops.reduce((n, l) => n + l.pieces.length, 0)).toBe(geo.stats.lineCount + geo.stats.arcCount);
            let offset = 0;
            for (const loop of geo.loops) {
                const edges = geo.edges.slice(offset, offset + loop.vertices.length);
                offset += loop.vertices.length;
                expect(edges.map(s => s.a)).toEqual(loop.vertices);
                let i = 0;
                for (const p of loop.pieces) {
                    expect(edges[i].a).toBe(p.a);
                    if (p.kind === 'line') {
                        expect(edges[i].b).toBe(p.b);
                        i++;
                        continue;
                    }
                    const sweep = p.endAngle - p.startAngle;
                    do {
                        const q = edges[i].b;
                        expect(Math.abs(Math.hypot(q.x - p.center.x, q.y - p.center.y) - p.radius)).toBeLessThan(1e-9);
                        let d = Math.atan2(q.y - p.center.y, q.x - p.center.x) - p.startAngle;
                        d = Math.atan2(Math.sin(d), Math.cos(d)); // (-pi, pi]
                        const along = d * Math.sign(sweep);
                        expect(along).toBeGreaterThanOrEqual(-1e-9);
                        expect(along).toBeLessThanOrEqual(Math.abs(sweep) + 1e-9);
                        i++;
                    } while (i < edges.length && edges[i - 1].b !== p.b);
                    expect(edges[i - 1].b).toBe(p.b);
                }
                expect(i).toBe(edges.length);
            }
        }

        it.each(Object.keys(cases))('tessellates %s', name => {
            assertTessellation(buildCaveContours(cases[name], OPTS));
        });

        it('tessellates blocky corners (no arcs)', () => {
            assertTessellation(buildCaveContours(cases['pillar'], { ...OPTS, cornerRadius: 0 }));
        });

        it.each([1, 3, 6])('tessellates a Depth %i cave', depth => {
            const { map } = buildCave(`edge-piece-${depth}`, depth);
            assertTessellation(buildCaveContours(map, { tileSize: 1, ...ContourConfig }));
        });
    });
});

describe('tutorial rooms', () => {
    TutorialConfig.rooms.forEach((room, i) => {
        it(`room ${i + 1}: valid contours, no self-intersections`, () => {
            const { map } = parseAsciiRoom(room.rows, 0x448aff);
            const geo = assertInvariants(map, OPTS, `room ${i + 1}`);
            assertNoSelfIntersections(geo.edges, `room ${i + 1}`);
        });
    });
});

describe('seeded procgen caves', () => {
    for (const depth of [1, 3, 6]) {
        it(`depth ${depth}: invariants, determinism, bounded segment multiplier`, () => {
            for (const seed of SWEEP_SEEDS) {
                const { map, edges: blocky } = buildCave(seed, depth);
                const label = `${seed}@${depth}`;
                const geo = assertInvariants(map, OPTS, label);
                if (seed === SWEEP_SEEDS[0]) assertNoSelfIntersections(geo.edges, label);
                expect(buildCaveContours(map, OPTS)).toEqual(geo);

                const blockyCount = blocky.filter(e => e.a.x !== e.b.x || e.a.y !== e.b.y).length;
                const mult = geo.edges.length / blockyCount;
                expect(mult, `${label} multiplier ${mult.toFixed(2)}`).toBeLessThanOrEqual(2 + OPTS.chordsPerQuarter);
                expect(mult).toBeGreaterThan(1);
            }
        });
    }

    it('blocky contours match the merged-edge segment count within border closure', () => {
        const { map } = buildCave('sweep-0', 1);
        const contour = buildCaveContours(map, BLOCKY);
        const merged = createMergedEdgesFromTilemap(map).filter(e => e.a.x !== e.b.x || e.a.y !== e.b.y);
        expect(Math.abs(contour.edges.length - merged.length)).toBeLessThanOrEqual(Math.max(4, merged.length * 0.1));
    });
});
