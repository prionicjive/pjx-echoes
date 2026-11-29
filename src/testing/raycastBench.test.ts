// Manual raycast benchmark (skipped unless BENCH=1):  BENCH=1 npx vitest run src/testing/raycastBench.test.ts
// Compares per-frame dynamic-light raycasting on a Depth 6 cave:
//   legacy  = old allocating raycast over blocky edges (the pre-change code path)
//   blocky  = new zero-alloc raycast, blocky edges, linear AABB filter
//   rounded = new zero-alloc raycast, rounded contour edges, linear AABB filter (no grid)
//   grid    = new zero-alloc raycast, rounded contour edges, SpatialGrid
// Desktop Node numbers: use for relative comparison, not absolute tablet timings.
import { describe, expect, it } from 'vitest';
import { buildCave } from './caves';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { toPlanckSegments } from '../utils/ContourAdapters';
import { Config } from '../config/Config';
import { LightsConfig } from '../config/LightsConfig';
import { CollisionUtils } from '../utils/CollisionUtils';
import { LightUtils } from '../utils/LightUtils';
import { createLightCollisionData, gatherNearbySegments, type LightCollisionData } from '../utils/SpatialGrid';
import { isLightInView } from '../light/LightCulling';
import type { Point, Segment } from '../utils/types';

const SEED = 'bench-depth-6';
const DEPTH = 6;
const FRAMES = 200;

function legacyPolygon(point: Point, segments: Segment[], numRays: number, radius: number) {
    const points: { point: Point; angle: number }[] = [];
    for (let i = 0; i < numRays; i++) {
        const angle = (i / numRays) * Math.PI * 2;
        const ray = { start: point, direction: { x: Math.cos(angle), y: Math.sin(angle) } };
        points.push({ point: CollisionUtils.findClosestIntersection(ray, segments, radius).point, angle });
    }
    return points;
}

describe.skipIf(!process.env.BENCH)('raycast benchmark (Depth 6)', () => {
    const { map, edges: blocky, skeleton } = buildCave(SEED, DEPTH);
    const rounded = toPlanckSegments(buildCaveContours(map, { tileSize: 1, ...Config.Contour }).edges);
    const lights = [
        { cfg: LightsConfig.PlayerLight, pos: skeleton.playerSpawnPosition },
        ...skeleton.sentryPositions.map(pos => ({ cfg: LightsConfig.SentryLight, pos })),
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
                else sink += LightUtils.buildLightPolygon(x, y, scratch, n, l.cfg!.numRays, r, bufs[i]);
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
});
