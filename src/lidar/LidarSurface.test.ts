import { describe, expect, it } from 'vitest';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { createLightCollisionData } from '../utils/SpatialGrid';
import { TileKind, isSolid, type TileMap } from '../utils/TileKind';
import { buildCave } from '../testing/caves';
import {
    buildLidarSurface, edgeAtParam, nextEdge, openNormal, paramOnEdge, prevEdge, traceLoopInterval,
} from './LidarSurface';

const grid = (...rows: string[]): TileMap => rows.map(r => [...r].map(c => (c === '#' ? TileKind.Wall : TileKind.Open)));
const OPTS = { tileSize: 1, cornerRadius: 0.4, chordsPerQuarter: 4 };

// A room with a pillar: two loops (room boundary and pillar), straight lines and arcs
const ROOM = grid(
    '#######',
    '#.....#',
    '#.....#',
    '#..#..#',
    '#.....#',
    '#######',
);

describe('buildLidarSurface', () => {
    const contours = buildCaveContours(ROOM, OPTS);
    const s = buildLidarSurface(contours);
    const segs = s.collision.segments;

    it('indexes every edge by loop, in travel order, with arc lengths', () => {
        expect(s.loopStart.length).toBe(contours.loops.length + 1);
        expect(s.loopStart[contours.loops.length]).toBe(segs.length);
        for (let k = 0; k < contours.loops.length; k++) {
            let sum = 0;
            for (let e = s.loopStart[k]; e < s.loopStart[k + 1]; e++) {
                expect(s.edgeLoop[e]).toBe(k);
                expect(s.edgeParam[e]).toBeCloseTo(sum, 12);
                sum += s.edgeLength[e];
                // Each edge ends where the next one (wrapping) starts
                const n = segs[nextEdge(s, e)];
                expect(Math.hypot(n.a.x - segs[e].b.x, n.a.y - segs[e].b.y)).toBeLessThan(1e-9);
                expect(prevEdge(s, nextEdge(s, e))).toBe(e);
            }
            expect(s.loopLength[k]).toBeCloseTo(sum, 12);
        }
    });

    it('maps points and arc lengths both ways', () => {
        for (let e = 0; e < segs.length; e++) {
            const { a, b } = segs[e];
            const k = s.edgeLoop[e];
            expect(paramOnEdge(s, e, a.x, a.y)).toBe(s.edgeParam[e]);
            const mid = paramOnEdge(s, e, (a.x + b.x) / 2, (a.y + b.y) / 2);
            expect(mid).toBeCloseTo(s.edgeParam[e] + s.edgeLength[e] / 2, 12);
            expect(edgeAtParam(s, k, mid)).toBe(e);
        }
    });

    it('puts the open-side normal on the open side of every straight edge', () => {
        // (Arc chords are skipped: a rounded inside corner covers part of an open tile, so tiles can't judge them.)
        const n = { x: 0, y: 0 };
        const at = (x: number, y: number) => isSolid(ROOM[Math.floor(y)][Math.floor(x)]);
        let checked = 0;
        for (let e = 0; e < segs.length; e++) {
            const { a, b } = segs[e];
            if (a.x !== b.x && a.y !== b.y) continue;
            checked++;
            openNormal(s, e, n);
            const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            expect(Math.hypot(n.x, n.y)).toBeCloseTo(1, 12);
            expect(at(mx + n.x * 0.05, my + n.y * 0.05), `edge ${e} open side`).toBe(false);
            expect(at(mx - n.x * 0.05, my - n.y * 0.05), `edge ${e} wall side`).toBe(true);
        }
        expect(checked).toBeGreaterThanOrEqual(8);
    });

    it('refuses collision data over other edges', () => {
        expect(() => buildLidarSurface(contours, createLightCollisionData(segs.slice(1)))).toThrow();
    });

    it('indexes a real cave consistently', () => {
        const { contours: cave } = buildCave('lidar-golden-3', 3);
        const cs = buildLidarSurface(cave);
        expect(cs.loopStart[cave.loops.length]).toBe(cave.edges.length);
        for (let e = 0; e < cave.edges.length; e++) {
            const n = cave.edges[nextEdge(cs, e)];
            expect(Math.hypot(n.a.x - cave.edges[e].b.x, n.a.y - cave.edges[e].b.y)).toBeLessThan(1e-9);
        }
    });
});

describe('traceLoopInterval', () => {
    const s = buildLidarSurface(buildCaveContours(ROOM, OPTS));
    const segs = s.collision.segments;

    it('runs from the start point through every vertex between to the end point', () => {
        const k = 0;
        const e0 = s.loopStart[k] + 2;
        const from = s.edgeParam[e0] + s.edgeLength[e0] * 0.25;
        const to = s.edgeParam[e0 + 3] + s.edgeLength[e0 + 3] * 0.5;
        const pts = traceLoopInterval(s, k, from, to);
        expect(pts).toHaveLength(5); // start, 3 vertices (starts of e0+1..e0+3), end
        const a0 = segs[e0].a, b0 = segs[e0].b;
        expect(pts[0].x).toBeCloseTo(a0.x + (b0.x - a0.x) * 0.25, 12);
        expect(pts[0].y).toBeCloseTo(a0.y + (b0.y - a0.y) * 0.25, 12);
        for (let v = 1; v <= 3; v++) expect([pts[v].x, pts[v].y]).toEqual([segs[e0 + v].a.x, segs[e0 + v].a.y]);
        let length = 0;
        for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        expect(length).toBeCloseTo(to - from, 9);
        for (const p of pts) expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1, 12);
    });

    it('stays on one edge for a short interval', () => {
        const e = s.loopStart[0];
        const pts = traceLoopInterval(s, 0, s.edgeParam[e] + 0.01, s.edgeParam[e] + 0.02);
        expect(pts).toHaveLength(2);
    });
});
