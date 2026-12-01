import { describe, expect, it } from 'vitest';
import { LidarConfig } from '../config/LidarConfig';
import { goldenLidarCases, sweepLidarCases } from '../testing/lidarCases';
import { legacyArcRuns, legacyLidarScan } from '../testing/lidarReference';
import { CollisionUtils } from '../utils/CollisionUtils';
import { getRayDirections } from '../utils/LightPolygon';
import { createLightCollisionData } from '../utils/SpatialGrid';
import type { Point, Segment } from '../utils/types';
import { findOpenArcRuns, sampleLidarGradient, scanLidar } from './LidarScan';

const seg = (ax: number, ay: number, bx: number, by: number): Segment => ({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
const samePoint = (p: Point, q: Point) => p.x === q.x && p.y === q.y;

describe('scanLidar parity with the original LidarPulse scan', () => {
    const cases = [...goldenLidarCases(), ...sweepLidarCases()];

    it('hits every ray at the bit-identical distance, on the same edge except at exact joint ties', () => {
        const dirs = getRayDirections(LidarConfig.numRays);
        const ties: string[] = [];
        let rays = 0;
        for (const { label, origin, collision } of cases) {
            const legacy = legacyLidarScan(origin, collision);
            const scan = scanLidar(origin.x, origin.y, collision);
            const segments = collision.segments;
            legacy.rays.forEach((ray, i) => {
                rays++;
                expect(Object.is(scan.hitT[i], ray.hitDistance), `${label} ray ${i} t`).toBe(true);
                const legacyEdge = ray.hitSegment ? segments.indexOf(ray.hitSegment) : -1;
                if (scan.hitEdge[i] === legacyEdge) return;
                // Only allowed difference: an exact tie between two edges that meet at the hit point (a joint),
                // where the grid keeps the lowest index and the old linear scan kept the first in cell order.
                const a = segments[scan.hitEdge[i]], b = segments[legacyEdge];
                const t = (s: Segment) => CollisionUtils.raySegmentT(origin.x, origin.y, dirs[i * 2], dirs[i * 2 + 1], s.a.x, s.a.y, s.b.x, s.b.y, Infinity);
                expect(t(a)).toBe(ray.hitDistance);
                expect(t(b)).toBe(ray.hitDistance);
                expect(samePoint(a.b, b.a) || samePoint(a.a, b.b) || samePoint(a.a, b.a) || samePoint(a.b, b.b)).toBe(true);
                expect(scan.hitEdge[i]).toBeLessThan(legacyEdge);
                ties.push(`${label} ray ${i}`);
            });
        }
        expect(rays).toBe(cases.length * LidarConfig.numRays);
        expect(ties).toEqual([]); // none on these caves; a future tie must be listed here and in docs/performance.md
    });

    it('builds glows identical to the original (points, colors, triggers, normals, order)', () => {
        for (const { label, origin, collision } of cases) {
            const legacy = legacyLidarScan(origin, collision).glows;
            const glows = scanLidar(origin.x, origin.y, collision).glows;
            expect(glows, label).toEqual(legacy);
        }
    });

    it('finds the same arc runs as the original renderArc at every radius step', () => {
        const out = new Int32Array(LidarConfig.numRays + 2);
        for (const { origin, collision } of goldenLidarCases()) {
            const { rays } = legacyLidarScan(origin, collision);
            const { hitT } = scanLidar(origin.x, origin.y, collision);
            for (let r = 0; r <= LidarConfig.maxRadius; r += 0.25) {
                const n = findOpenArcRuns(hitT, r, out);
                const runs = Array.from({ length: n }, (_, k) =>
                    Array.from({ length: out[k * 2 + 1] }, (_, j) => (out[k * 2] + j) % hitT.length));
                expect(runs).toEqual(legacyArcRuns(rays, r));
            }
        }
    });

    it('falls back to a linear scan with the same result when there is no grid', () => {
        const { origin, collision } = goldenLidarCases()[0];
        const withGrid = scanLidar(origin.x, origin.y, collision);
        const linear = scanLidar(origin.x, origin.y, { segments: collision.segments, grid: null });
        expect(linear).toEqual(withGrid);
    });
});

describe('scanLidar on hand-built walls', () => {
    it('hits nothing in an empty cave', () => {
        const scan = scanLidar(0, 0, createLightCollisionData([]), 8, 10);
        expect([...scan.hitEdge]).toEqual(new Array(8).fill(-1));
        expect([...scan.hitT]).toEqual(new Array(8).fill(10));
        expect(scan.glows).toEqual([]);
    });

    it('ignores a wall exactly at maxRadius', () => {
        const scan = scanLidar(0, 0, createLightCollisionData([seg(10, -1, 10, 1)]), 4, 10);
        expect(scan.hitEdge[0]).toBe(-1);
        expect(scan.glows).toEqual([]);
    });

    it('gives an edge hit by one ray a 10 cm glow along the edge, normal toward the origin', () => {
        const scan = scanLidar(0, 0, createLightCollisionData([seg(5, -1, 5, 1)]), 4, 10);
        expect([...scan.hitEdge]).toEqual([0, -1, -1, -1]);
        expect(scan.glows).toHaveLength(1);
        const [g] = scan.glows;
        expect(g.triggerRadius).toBe(5);
        expect(g.normal).toEqual({ x: -1, y: 0 });
        expect(g.points.map(p => p.position)).toEqual([{ x: 5, y: -0.05 }, { x: 5, y: 0.05 }]);
        expect(g.points[0].color).toBe(sampleLidarGradient(0.5));
    });

    it('merges the first and last groups on the same edge, wrap group first', () => {
        // 8 rays; rays 7, 0, 1 hit the line x = 5, the rest miss (maxRadius 10)
        const scan = scanLidar(0, 0, createLightCollisionData([seg(5, -10, 5, 10)]), 8, 10);
        expect([...scan.hitEdge]).toEqual([0, 0, -1, -1, -1, -1, -1, 0]);
        expect(scan.glows).toHaveLength(2);
        // Ray pairs 7 -> 0 (bridging the wrap) and 0 -> 1; output is sorted by trigger, which for the two
        // ~7.07 m rays differs only in the last bits, so compare as a set.
        const ends = scan.glows.map(g => g.points.map(p => Math.sign(Math.round(p.position.y))).join('>')).sort();
        expect(ends).toEqual(['-1>0', '0>1']);
        const [a, b] = scan.glows;
        expect(a.points.includes(b.points[0]) || a.points.includes(b.points[1])).toBe(true); // shared ray-0 point
    });

    it('gives a ray through a joint to the lower edge index', () => {
        // Ray 0 passes exactly through (5, 0), where both edges meet
        const scan = scanLidar(0, 0, createLightCollisionData([seg(5, 0, 5, 1), seg(5, -1, 5, 0)]), 4, 10);
        expect(scan.hitEdge[0]).toBe(0);
        expect(scan.hitT[0]).toBe(5);
    });
});

describe('findOpenArcRuns', () => {
    const runs = (hitT: number[], r: number) => {
        const out = new Int32Array(hitT.length + 2);
        const n = findOpenArcRuns(Float64Array.from(hitT), r, out);
        return Array.from({ length: n }, (_, k) => [out[k * 2], out[k * 2 + 1]]);
    };

    it('matches the original on small patterns', () => {
        const patterns = [[], [9], [1], [9, 9, 9], [1, 1, 1], [9, 1, 9], [1, 9, 1], [9, 9, 1, 9], [9, 1, 9, 1, 9, 9], [1, 9, 9, 1, 9, 1]];
        for (const p of patterns) {
            const expected = legacyArcRuns(p.map(hitDistance => ({ hitDistance })), 5);
            const actual = runs(p, 5).map(([start, len]) => Array.from({ length: len }, (_, j) => (start + j) % p.length));
            expect(actual, JSON.stringify(p)).toEqual(expected);
        }
    });

    it('keeps a fully open circle as one unclosed run', () => {
        expect(runs([9, 9, 9, 9], 5)).toEqual([[0, 4]]);
    });
});
