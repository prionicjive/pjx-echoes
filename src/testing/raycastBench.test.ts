// Manual raycast benchmark (skipped unless BENCH=1):  BENCH=1 npx vitest run src/testing/raycastBench.test.ts
// Compares per-frame dynamic-light raycasting on a Depth 6 cave:
//   legacy  = old allocating raycast over blocky edges (the pre-change code path)
//   blocky  = new zero-alloc raycast, blocky edges, linear AABB filter
//   rounded = new zero-alloc raycast, rounded contour edges, linear AABB filter (no grid)
//   grid    = new zero-alloc raycast, rounded contour edges, SpatialGrid
// plus rays/ms for single closest-hit rays (LIDAR-shaped 25 m, feeler-shaped 3 m):
//   gather + linear = gatherNearbySegments + raySegmentT over the result (the original LidarPulse scan)
//   grid.raycast    = SpatialGrid.raycast cell walk with early exit
// plus ms per LIDAR pulse scan (360 rays to 25 m + turning hits into glows / stretches):
//   original  = legacyLidarScan (frozen copy of the pre-LidarScan LidarPulse constructor, same-edge glows)
//   LidarScan = scanLidar (grid.raycast + contour walk between neighbouring hits, grazing stretches split at
//               LidarConfig.maxRadialSpan); unsplit = the same with maxRadialSpan Infinity (the split's A/B)
// Desktop Node numbers: use for relative comparison, not absolute tablet timings.
import { describe, expect, it } from 'vitest';
import { buildCave } from './caves';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { Config } from '../config/Config';
import { LidarConfig } from '../config/LidarConfig';
import { EntityLooks } from '../config/EntityLooks';
import { findClosestIntersection } from './rayReference';
import { buildLightPolygon, getRayDirections } from '../utils/LightPolygon';
import { CollisionUtils } from '../utils/CollisionUtils';
import { createLightCollisionData, gatherNearbySegments, type GridRayHit, type LightCollisionData } from '../utils/SpatialGrid';
import { isLightInView } from '../light/LightCulling';
import { scanLidar } from '../lidar/LidarScan';
import { buildLidarSurface } from '../lidar/LidarSurface';
import { legacyLidarScan } from './lidarReference';
import type { Point, Segment } from '../utils/types';

const SEED = 'bench-depth-6';
const DEPTH = 6;
const FRAMES = 200;

function legacyPolygon(point: Point, segments: Segment[], numRays: number, radius: number) {
    const points: { point: Point; angle: number }[] = [];
    for (let i = 0; i < numRays; i++) {
        const angle = (i / numRays) * Math.PI * 2;
        const ray = { start: point, direction: { x: Math.cos(angle), y: Math.sin(angle) } };
        points.push({ point: findClosestIntersection(ray, segments, radius).point, angle });
    }
    return points;
}

describe.skipIf(!process.env.BENCH)('raycast benchmark (Depth 6)', () => {
    const { map, edges: blocky, skeleton } = buildCave(SEED, DEPTH);
    const contours = buildCaveContours(map, { tileSize: 1, ...Config.Contour });
    const rounded = contours.edges;
    const lights = [
        { cfg: EntityLooks.Player.light!, pos: skeleton.playerSpawnPosition },
        ...skeleton.sentryPositions.map(pos => ({ cfg: EntityLooks.Sentry.light!, pos })),
    ].filter(l => l.cfg);

    function run(label: string, data: LightCollisionData, mode: 'legacy' | 'fast', scale = 0) {
        // scale > 0: cull lights outside the view centred on the player (viewport 1280x720 px / scale)
        const p0 = skeleton.playerSpawnPosition;
        const view = scale > 0 ? { minX: p0.x - 1280 / scale / 32, maxX: p0.x + 1280 / scale / 32, minY: p0.y - 720 / scale / 32, maxY: p0.y + 720 / scale / 32 } : null;
        const scratch: Segment[] = [];
        const bufs = lights.map(l => new Float32Array(l.cfg!.numRays * 2));
        let segSum = 0, calls = 0, sink = 0, culled = 0;
        // warm-up
        for (let f = 0; f < 60; f++) frame(f);
        segSum = 0; calls = 0; culled = 0;
        const t0 = performance.now();
        for (let f = 0; f < FRAMES; f++) frame(f);
        const ms = (performance.now() - t0) / FRAMES;
        function frame(f: number) {
            lights.forEach((l, i) => {
                const x = l.pos.x + 0.5 + Math.sin(f * 0.05 + i) * 0.4;
                const y = l.pos.y + 0.5 + Math.cos(f * 0.04 + i) * 0.4;
                const r = l.cfg!.baseRadius;
                if (view && i > 0 && !isLightInView(x, y, r, view, 1)) { culled++; return; }
                const bounds = { minX: x - r, maxX: x + r, minY: y - r, maxY: y + r };
                const n = gatherNearbySegments(data, bounds, scratch);
                if (mode === 'legacy') sink += legacyPolygon({ x, y }, scratch.slice(0, n), l.cfg!.numRays, r).length;
                else sink += buildLightPolygon(x, y, scratch, n, l.cfg!.numRays, r, bufs[i]);
                segSum += n; calls++;
            });
        }
        const result = { label, msPerFrame: +ms.toFixed(3), avgSegsPerLight: +(segSum / calls).toFixed(1), lightsRaycast: +(calls / FRAMES).toFixed(1) };
        expect(sink).toBeGreaterThan(0);
        return result;
    }

    it('reports ms/frame and segment tests per light', () => {
        const blockyData = { segments: blocky, grid: null };
        const roundedData = { segments: rounded, grid: null };
        const gridData = createLightCollisionData(rounded);
        const pass = () => [
            run('legacy  (blocky, alloc)', blockyData, 'legacy'),
            run('blocky  (zero-alloc)', blockyData, 'fast'),
            run('rounded (no grid)', roundedData, 'fast'),
            run('rounded (grid)', gridData, 'fast'),
            run('rounded (grid) + cull @1.0x', gridData, 'fast', 1),
            run('rounded (grid) + cull @0.6x', gridData, 'fast', 0.6),
            run('rounded (grid) + cull @2.0x', gridData, 'fast', 2),
        ];
        pass(); // JIT warm pass; report the second
        const rows = pass();
        console.log(`\nDepth ${DEPTH}: ${lights.length} dynamic lights, ${blocky.length} blocky segs, ${rounded.length} rounded segs, ${FRAMES} frames`);
        console.table(rows);
    }, 120_000);

    it('reports rays/ms for single closest-hit rays (gather + linear vs grid.raycast)', () => {
        const data = createLightCollisionData(rounded);
        const grid = data.grid!;
        const origins = [skeleton.playerSpawnPosition, ...skeleton.sentryPositions].map(p => ({ x: p.x + 0.5, y: p.y + 0.5 }));
        const NUM_RAYS = 360;
        const dirs = getRayDirections(NUM_RAYS);
        const scratch: typeof rounded = [];
        const hit: GridRayHit = { t: 0, index: 0 };

        // Same closest hit both ways; returns a checksum so the JIT can't drop the work.
        function linear(maxR: number): number {
            let sum = 0;
            for (const o of origins) {
                const n = gatherNearbySegments(data, { minX: o.x - maxR, maxX: o.x + maxR, minY: o.y - maxR, maxY: o.y + maxR }, scratch);
                for (let i = 0; i < NUM_RAYS; i++) {
                    let best = maxR;
                    for (let s = 0; s < n; s++) {
                        const g = scratch[s];
                        const t = CollisionUtils.raySegmentT(o.x, o.y, dirs[i * 2], dirs[i * 2 + 1], g.a.x, g.a.y, g.b.x, g.b.y, best);
                        if (t >= 0 && t < best) best = t;
                    }
                    sum += best;
                }
            }
            return sum;
        }
        function cast(maxR: number): number {
            let sum = 0;
            for (const o of origins) {
                for (let i = 0; i < NUM_RAYS; i++) sum += grid.raycast(o.x, o.y, dirs[i * 2], dirs[i * 2 + 1], maxR, hit) ? hit.t : maxR;
            }
            return sum;
        }
        function time(fn: (r: number) => number, maxR: number) {
            for (let k = 0; k < 5; k++) fn(maxR); // warm-up
            const reps = 40;
            let sink = 0;
            const t0 = performance.now();
            for (let k = 0; k < reps; k++) sink += fn(maxR);
            const ms = performance.now() - t0;
            return { raysPerMs: Math.round((reps * origins.length * NUM_RAYS) / ms), sink: sink / reps };
        }

        const rows = [25, 3].flatMap(maxR => {
            const a = time(linear, maxR), b = time(cast, maxR);
            expect(b.sink).toBeCloseTo(a.sink, 6);
            return [
                { label: `${maxR} m gather + linear`, raysPerMs: a.raysPerMs },
                { label: `${maxR} m grid.raycast`, raysPerMs: b.raysPerMs },
            ];
        });
        console.log(`
Depth ${DEPTH}: ${origins.length} origins x ${NUM_RAYS} rays, ${rounded.length} rounded segs`);
        console.table(rows);
    }, 120_000);

    it('reports ms per LIDAR pulse scan (original vs LidarScan)', () => {
        const data = createLightCollisionData(rounded);
        const surface = buildLidarSurface(contours, data);
        const origins = [skeleton.playerSpawnPosition, ...skeleton.sentryPositions].map(p => ({ x: p.x + 0.5, y: p.y + 0.5 }));
        const legacy = (o: Point) => legacyLidarScan(o, data).glows.length;
        const fast = (o: Point) => scanLidar(o.x, o.y, surface).stretches.length;
        const unsplit = (o: Point) => scanLidar(o.x, o.y, surface, LidarConfig.numRays, LidarConfig.maxRadius, Infinity).stretches.length;
        function time(fn: (o: Point) => number) {
            for (let k = 0; k < 3; k++) for (const o of origins) fn(o); // warm-up
            const reps = 10;
            let glows = 0;
            const t0 = performance.now();
            for (let k = 0; k < reps; k++) for (const o of origins) glows += fn(o);
            const ms = performance.now() - t0;
            return { msPerPulse: ms / (reps * origins.length), glowsPerPulse: glows / (reps * origins.length) };
        }
        const rounds = 5;
        const rows: { label: string; msPerPulse: number; glowsPerPulse: number }[] = [];
        let a = { msPerPulse: 0, glowsPerPulse: 0 }, b = { msPerPulse: 0, glowsPerPulse: 0 }, c = { msPerPulse: 0, glowsPerPulse: 0 };
        for (let r = 0; r < rounds; r++) { // interleaved A/B/C, best of each
            const ra = time(legacy), rb = time(fast), rc = time(unsplit);
            if (r === 0 || ra.msPerPulse < a.msPerPulse) a = ra;
            if (r === 0 || rb.msPerPulse < b.msPerPulse) b = rb;
            if (r === 0 || rc.msPerPulse < c.msPerPulse) c = rc;
        }
        rows.push({ label: 'original (gather + linear, segKey; glows)', msPerPulse: +a.msPerPulse.toFixed(3), glowsPerPulse: a.glowsPerPulse });
        rows.push({ label: 'LidarScan (grid.raycast, contour walk; stretches)', msPerPulse: +b.msPerPulse.toFixed(3), glowsPerPulse: b.glowsPerPulse });
        rows.push({ label: 'LidarScan unsplit (maxRadialSpan Infinity)', msPerPulse: +c.msPerPulse.toFixed(3), glowsPerPulse: c.glowsPerPulse });
        console.log(`
Depth ${DEPTH}: ${origins.length} origins, ${rounded.length} rounded segs, best of ${rounds} interleaved rounds; speedup ${(a.msPerPulse / b.msPerPulse).toFixed(1)}x`);
        console.table(rows);
    }, 120_000);
});
