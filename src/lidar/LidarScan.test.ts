import { describe, expect, it } from 'vitest';
import { LidarConfig } from '../config/LidarConfig';
import { buildPracticeRoom } from '../testing/caves';
import { goldenLidarCases, sweepLidarCases } from '../testing/lidarCases';
import { legacyArcRuns, legacyLidarScan } from '../testing/lidarReference';
import { buildCaveContours } from '../utils/CaveContourUtils';
import { CollisionUtils } from '../utils/CollisionUtils';
import { getRayDirections } from '../utils/LightPolygon';
import type { GridRayHit } from '../utils/SpatialGrid';
import { TileKind } from '../utils/TileKind';
import type { Point, Segment } from '../utils/types';
import { LidarCoverage } from './LidarCoverage';
import { findOpenArcRuns, sampleLidarGradient, sampleRevealGradient, scanLidar, stretchRanges, traceGlow, traceGradientGlow, type RevealGradient, type ScanStretch } from './LidarScan';
import { buildLidarSurface, openNormal, paramOnEdge, traceLoopInterval, type LidarSurface } from './LidarSurface';

const samePoint = (p: Point, q: Point) => p.x === q.x && p.y === q.y;

/** Closed loops from vertex lists in travel order (wall on the right of travel, y-down). */
function polygonSurface(...rings: Point[][]): LidarSurface {
    const edges: Segment[] = rings.flatMap(r => r.map((a, i) => ({ a, b: r[(i + 1) % r.length] })));
    return buildLidarSurface({ edges, loops: rings.map(vertices => ({ vertices, pieces: [], signedArea: 0 })) });
}

/** Solid block [x0, x1] x [y0, y1] seen from outside: its faces as one loop. */
const block = (x0: number, y0: number, x1: number, y1: number): Point[] =>
    [{ x: x0, y: y1 }, { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }];

/** Covered arcs of loop k, joining the interval that ends at the loop's end with the one starting at 0. */
function arcs(c: LidarCoverage, s: LidarSurface, k: number): [number, number][] {
    const iv = c.covered(k);
    const L = s.loopLength[k];
    if (iv.length >= 2 && iv[0][0] === 0 && iv[iv.length - 1][1] === L) {
        const last = iv.pop()!;
        iv[0] = [last[0], iv[0][1] + L];
    }
    return iv;
}

/** Practice room `index` (0-based) as the LIDAR sees it, with the pulse fired at the spawn tile's centre. */
function practiceCase(index: number) {
    const { contours, skeleton } = buildPracticeRoom(index);
    const p = skeleton.playerSpawnPosition;
    return { label: `practice ${index + 1} spawn`, origin: { x: p.x + 0.5, y: p.y + 0.5 }, surface: buildLidarSurface(contours) };
}

/** Distances from (ox, oy) of every point the stretch draws (its ends and the loop vertices between). */
function tracedDistances(s: LidarSurface, st: ScanStretch, ox: number, oy: number): number[] {
    const ranges: number[] = [];
    stretchRanges(s, st, ranges);
    const d: number[] = [];
    for (let r = 0; r < ranges.length; r += 2) {
        for (const p of traceLoopInterval(s, st.loop, ranges[r], ranges[r + 1])) d.push(Math.hypot(p.x - ox, p.y - oy));
    }
    return d;
}

/** Largest step between consecutive trigger radii (the stretches are already sorted by trigger). */
function largestTriggerStep(stretches: readonly ScanStretch[]): number {
    let step = 0;
    for (let i = 1; i < stretches.length; i++) step = Math.max(step, stretches[i].triggerRadius - stretches[i - 1].triggerRadius);
    return step;
}

/** Claims every stretch of a scan in order, as LidarManager does. */
function coverageOf(s: LidarSurface, stretches: readonly ScanStretch[]): LidarCoverage {
    const c = new LidarCoverage(s.loopLength);
    const out: number[] = [];
    for (const st of stretches) c.claim(st.loop, st.from, st.length, out);
    return c;
}

describe('scanLidar rays (unchanged from the original LidarPulse scan)', () => {
    const cases = [...goldenLidarCases(), ...sweepLidarCases()];

    it('hits every ray at the bit-identical distance, on the same edge except at exact joint ties', () => {
        const dirs = getRayDirections(LidarConfig.numRays);
        const ties: string[] = [];
        let rays = 0;
        for (const { label, origin, collision, surface } of cases) {
            const legacy = legacyLidarScan(origin, collision);
            const scan = scanLidar(origin.x, origin.y, surface);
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

    it('finds the same arc runs as the original renderArc at every radius step', () => {
        const out = new Int32Array(LidarConfig.numRays + 2);
        for (const { origin, collision, surface } of goldenLidarCases()) {
            const { rays } = legacyLidarScan(origin, collision);
            const { hitT } = scanLidar(origin.x, origin.y, surface);
            for (let r = 0; r <= LidarConfig.maxRadius; r += 0.25) {
                const n = findOpenArcRuns(hitT, r, out);
                const runs = Array.from({ length: n }, (_, k) =>
                    Array.from({ length: out[k * 2 + 1] }, (_, j) => (out[k * 2] + j) % hitT.length));
                expect(runs).toEqual(legacyArcRuns(rays, r));
            }
        }
    });

    it('falls back to a linear scan with the same result when there is no grid', () => {
        const { origin, surface } = goldenLidarCases()[0];
        const withGrid = scanLidar(origin.x, origin.y, surface);
        const linear = scanLidar(origin.x, origin.y, { ...surface, collision: { segments: surface.collision.segments, grid: null } });
        expect(linear).toEqual(withGrid);
    });
});

describe('scanLidar stretches on hand-built walls', () => {
    it('reveals nothing in an empty cave', () => {
        const scan = scanLidar(0, 0, polygonSurface(), 8, 10);
        expect([...scan.hitEdge]).toEqual(new Array(8).fill(-1));
        expect([...scan.hitT]).toEqual(new Array(8).fill(10));
        expect(scan.stretches).toEqual([]);
    });

    it('ignores a wall exactly at maxRadius', () => {
        const scan = scanLidar(0, 0, polygonSurface(block(10, -1, 11, 1)), 4, 10);
        expect(scan.hitEdge[0]).toBe(-1);
        expect(scan.stretches).toEqual([]);
    });

    it('follows a wall hit by one ray out to maxRadius on both sides (no fixed-size dash)', () => {
        // 8 rays, maxRadius 6: only ray 0 reaches the face x = 5; the face stays in reach for |y| <= sqrt(11)
        const s = polygonSurface(block(5, -10, 6, 10));
        const scan = scanLidar(0, 0, s, 8, 6);
        expect([...scan.hitEdge].map(e => e >= 0)).toEqual([true, false, false, false, false, false, false, false]);
        const covered = coverageOf(s, scan.stretches).covered(0);
        expect(covered).toHaveLength(1);
        expect(covered[0][1] - covered[0][0]).toBeCloseTo(2 * Math.sqrt(11), 9);
        // The face runs from 5 m to 6 m away, so it is split (maxRadialSpan); its far ends trigger at the reach
        const triggers = scan.stretches.map(st => st.triggerRadius);
        expect(Math.max(...triggers)).toBeCloseTo(6, 9);
        for (const t of triggers) expect(t).toBeLessThanOrEqual(6);
    });

    it('joins neighbouring hits on one face and stops at the corner where the wall turns away', () => {
        // Rays 7, 0, 1 hit the face x = 5 at y = -5, 0, 5; beyond them the face runs on to maxRadius 10 (|y| = sqrt(75))
        const s = polygonSurface(block(5, -10, 6, 10));
        const scan = scanLidar(0, 0, s, 8, 10);
        const covered = coverageOf(s, scan.stretches).covered(0);
        expect(covered).toHaveLength(1);
        expect(covered[0][1] - covered[0][0]).toBeCloseTo(2 * Math.sqrt(75), 9);
    });

    it('never bridges rays that hit nothing, and follows a near wall around its visible corner', () => {
        // Two blocks with a gap at y in (-1, 1): ray 0 passes through it. Each block shows its face x = 5 out to
        // maxRadius and, at a grazing angle, its 1 m face toward the gap, then turns away.
        const s = polygonSurface(block(5, -10, 6, -1), block(5, 1, 6, 10));
        const scan = scanLidar(0, 0, s, 8, 10);
        expect(scan.hitEdge[0]).toBe(-1);
        const c = coverageOf(s, scan.stretches);
        for (const k of [0, 1]) {
            expect(arcs(c, s, k)).toHaveLength(1);
            expect(c.coveredLength(k)).toBeCloseTo(Math.sqrt(75) - 1 + 1, 9);
        }
        for (const st of scan.stretches) {
            for (const p of traceLoopInterval(s, st.loop, st.from, st.from + st.length)) {
                expect(Math.abs(p.y)).toBeGreaterThanOrEqual(1 - 1e-12);
            }
        }
    });

    it('does not reveal a wall in the shadow of a nearer one', () => {
        // The block x in [3, 4], |y| <= 0.5 hides the far face x = 8 for |y| < 0.5 * 8 / 3 (shadow of its near
        // corners). The far face is loop 1's first edge, from y = 20 (arc length 0) to y = -20 (arc length 40).
        const s = polygonSurface(block(3, -0.5, 4, 0.5), block(8, -20, 9, 20));
        const scan = scanLidar(0, 0, s, 360, 25);
        const shadow = 0.5 * 8 / 3;
        const covered = coverageOf(s, scan.stretches).covered(1);
        expect(covered).toHaveLength(2);
        expect(covered[0][0]).toBeCloseTo(0, 9);
        expect(covered[0][1]).toBeCloseTo(20 - shadow, 9);
        expect(covered[1][0]).toBeCloseTo(20 + shadow, 9);
        expect(covered[1][1]).toBeCloseTo(40, 9);
    });

    it('reveals a round pillar continuously from tangent to tangent, even where rays are wider than its chords', () => {
        // One wall tile with corner radius 0.5 is a circle (4 x 4 chords of ~0.196 m) seen from 15 m, where rays are
        // ~0.26 m apart: no chord is hit by two rays, which is what used to leave curves as dots.
        const W = 40, H = 9;
        const map = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) =>
            x === 0 || y === 0 || x === W - 1 || y === H - 1 || (x === 30 && y === 4) ? TileKind.Wall : TileKind.Open));
        const contours = buildCaveContours(map, { tileSize: 1, cornerRadius: 0.5, chordsPerQuarter: 4 });
        const s = buildLidarSurface(contours);
        const pillar = contours.loops.findIndex(l => l.vertices.every(v => Math.hypot(v.x - 30.5, v.y - 4.5) < 0.51));
        expect(pillar).toBeGreaterThanOrEqual(0);

        const scan = scanLidar(15.5, 4.5, s);
        const pillarRays = [...scan.hitEdge].filter(e => e >= 0 && s.edgeLoop[e] === pillar).length;
        expect(pillarRays).toBeGreaterThanOrEqual(3);
        const c = coverageOf(s, scan.stretches);
        expect(arcs(c, s, pillar)).toHaveLength(1);
        // Exactly the chords that face the origin, from silhouette vertex to silhouette vertex
        const n = { x: 0, y: 0 };
        let facing = 0;
        for (let e = s.loopStart[pillar]; e < s.loopStart[pillar + 1]; e++) {
            const { a, b } = s.collision.segments[e];
            openNormal(s, e, n);
            if (n.x * (15.5 - (a.x + b.x) / 2) + n.y * (4.5 - (a.y + b.y) / 2) > 0) facing += s.edgeLength[e];
        }
        expect(facing).toBeGreaterThan(2 * 0.5 * Math.acos(0.5 / 15) * 0.95); // about half the circle
        expect(c.coveredLength(pillar)).toBeCloseTo(facing, 9);
    });

    it('unrolls a grazing corridor wall behind the wavefront instead of in ray-pair chunks', () => {
        // Corridor 2 m wide along +x (faces y = -1 and y = 1), origin on its axis. Neighbouring 1° rays hit a face
        // ever farther apart (3° at 19 m, then nothing within 25 m), so ray-pair stretches span metres in depth.
        const s = polygonSurface(block(-2, -3, 40, -1), block(-2, 1, 40, 3));
        const span = LidarConfig.maxRadialSpan;
        const whole = scanLidar(0, 0, s, 360, 25, Infinity);
        const split = scanLidar(0, 0, s, 360, 25);
        for (const k of [0, 1]) {
            const onWall = (st: ScanStretch) => st.loop === k;
            const w = whole.stretches.filter(onWall), p = split.stretches.filter(onWall);
            // Unsplit: the last ray pair and the silhouette walk to the reach pop in steps of about 6 m
            expect(largestTriggerStep(w)).toBeGreaterThan(5);
            expect(Math.max(...w.map(st => st.triggerRadius - Math.min(...tracedDistances(s, st, 0, 0))))).toBeGreaterThan(2);
            // Split: one piece per <= maxRadialSpan of depth, each trigger right at its far end
            expect(largestTriggerStep(p)).toBeLessThanOrEqual(span + 1e-9);
            expect(p.filter(st => st.triggerRadius > 5).length).toBeGreaterThanOrEqual((25 - 5) / span);
            for (const st of p) {
                const d = tracedDistances(s, st, 0, 0);
                expect(st.triggerRadius).toBeCloseTo(Math.max(...d), 9);
                expect(st.triggerRadius - Math.min(...d)).toBeLessThanOrEqual(span + 1e-9);
            }
            expect(p[p.length - 1].triggerRadius).toBeCloseTo(25, 9);
            // Same wall revealed
            expect(coverageOf(s, p).covered(k)).toEqual(coverageOf(s, w).covered(k).map(([a, b]) => [
                expect.closeTo(a, 9), expect.closeTo(b, 9),
            ]));
        }
    });

    it('gives a ray through a joint to the lower edge index', () => {
        // Ray 0 passes exactly through (5, 0), where edges 0 and 1 meet
        const s = polygonSurface([{ x: 5, y: 1 }, { x: 5, y: 0 }, { x: 5, y: -1 }, { x: 6, y: -1 }, { x: 6, y: 1 }]);
        const scan = scanLidar(0, 0, s, 4, 10);
        expect(scan.hitEdge[0]).toBe(0);
        expect(scan.hitT[0]).toBe(5);
    });

    it('colours a glow by distance from the pulse origin', () => {
        const s = polygonSurface(block(5, -10, 6, 10));
        const pts = traceGlow(s, 0, 10, 10.5, 0, 0, 10); // face x = 5 from y = 0 to y = -0.5
        expect(pts[0].color).toBe(sampleLidarGradient(0.5));
        expect([pts[0].nx, pts[0].ny]).toEqual([-1, -0]);
    });

    it('colours a styled pulse on its own gradient (the Ascendant sonar, #207)', () => {
        const s = polygonSurface(block(5, -10, 6, 10));
        const gradient = [{ t: 0, color: 0x000000 }, { t: 1, color: 0x0000ff }];
        const pts = traceGlow(s, 0, 10, 10.5, 0, 0, 10, gradient);
        expect(pts[0].color).toBe(sampleLidarGradient(0.5, gradient));
        expect(pts[0].color).toBe(0x000080);
    });
});

describe('scanLidar stretches on real caves (3 caves, every spawn and Sentry)', () => {
    const cases = [...goldenLidarCases(), ...sweepLidarCases()];

    it('sorts stretches by trigger radius, each at least as far as its ends and never beyond maxRadius', () => {
        let atReach = 0;
        for (const { label, origin, surface } of cases) {
            const { stretches } = scanLidar(origin.x, origin.y, surface);
            const ranges: number[] = [];
            stretches.forEach((st, i) => {
                if (i > 0) expect(st.triggerRadius, label).toBeGreaterThanOrEqual(stretches[i - 1].triggerRadius);
                // Exact: a wall clipped at maxRadius used to get 25.000000000000004 (Math.hypot), which the
                // wavefront (clamped at maxRadius) never reached, so those stretches were never drawn
                expect(st.triggerRadius, label).toBeLessThanOrEqual(LidarConfig.maxRadius);
                if (st.triggerRadius === LidarConfig.maxRadius) atReach++;
                // `from` stays on the loop (only `from + length` may run past its end), split pieces included
                expect(st.from, label).toBeGreaterThanOrEqual(0);
                expect(st.from, label).toBeLessThanOrEqual(surface.loopLength[st.loop]);
                ranges.length = 0;
                stretchRanges(surface, st, ranges);
                let nearest = Infinity;
                for (let r = 0; r < ranges.length; r += 2) {
                    const pts = traceLoopInterval(surface, st.loop, ranges[r], ranges[r + 1]);
                    for (const p of pts) {
                        const d = Math.hypot(p.x - origin.x, p.y - origin.y);
                        expect(d).toBeLessThanOrEqual(st.triggerRadius + 1e-9);
                        nearest = Math.min(nearest, d);
                    }
                }
                // Long grazing walls are split: no stretch spans more than maxRadialSpan in depth
                expect(st.triggerRadius - nearest, label).toBeLessThanOrEqual(LidarConfig.maxRadialSpan + 1e-9);
            });
        }
        expect(atReach).toBeGreaterThan(0); // the maxRadius clip is exercised on these caves
    });

    it('reveals exactly the wall an unsplit scan reveals (splitting only changes when, not what)', () => {
        let extra = 0;
        for (const { label, origin: o, surface: s } of [...cases, practiceCase(0), practiceCase(1), practiceCase(2)]) {
            const whole = scanLidar(o.x, o.y, s, LidarConfig.numRays, LidarConfig.maxRadius, Infinity);
            const split = scanLidar(o.x, o.y, s);
            expect(split.hitT, label).toEqual(whole.hitT);
            expect(split.hitEdge, label).toEqual(whole.hitEdge);
            extra += split.stretches.length - whole.stretches.length;
            const sum = (st: readonly ScanStretch[]) => st.reduce((t, x) => t + x.length, 0);
            expect(sum(split.stretches), label).toBeCloseTo(sum(whole.stretches), 9);
            const cs = coverageOf(s, split.stretches), cw = coverageOf(s, whole.stretches);
            for (let k = 0; k < s.loopLength.length; k++) {
                expect(cs.covered(k), `${label} loop ${k}`).toEqual(cw.covered(k).map(([a, b]) => [expect.closeTo(a, 9), expect.closeTo(b, 9)]));
            }
        }
        expect(extra).toBeGreaterThan(0); // the split is exercised on these caves
    });

    it('unrolls the Practice 1 hallway (right of spawn) in steps of at most maxRadialSpan', () => {
        // Hallway walls are the faces y = 2 and y = 5 for x in about 8.5..21.5 (rounded corners), 1.5 m from spawn
        const { origin: o, surface: s } = practiceCase(0);
        const onHallway = (y: number) => (st: ScanStretch) => {
            const ranges: number[] = [];
            stretchRanges(s, st, ranges);
            for (let r = 0; r < ranges.length; r += 2) {
                for (const p of traceLoopInterval(s, st.loop, ranges[r], ranges[r + 1])) {
                    if (Math.abs(p.y - y) > 1e-9 || p.x < 8 || p.x > 22) return false;
                }
            }
            return true;
        };
        const whole = scanLidar(o.x, o.y, s, LidarConfig.numRays, LidarConfig.maxRadius, Infinity);
        const split = scanLidar(o.x, o.y, s);
        for (const y of [2, 5]) {
            const w = whole.stretches.filter(onHallway(y)), p = split.stretches.filter(onHallway(y));
            expect(w.length).toBeGreaterThan(5);
            expect(largestTriggerStep(w)).toBeGreaterThan(2); // the old lagged chunks
            expect(largestTriggerStep(p)).toBeLessThanOrEqual(LidarConfig.maxRadialSpan + 1e-9);
            expect(p[p.length - 1].triggerRadius).toBeCloseTo(w[w.length - 1].triggerRadius, 9);
        }
    });

    it('covers every ray hit and nearly all wall a 16x denser scan would hit', () => {
        const dense = 360 * 16;
        const dirs = getRayDirections(dense);
        const hit: GridRayHit = { t: 0, index: 0 };
        let worst = 1;
        for (const { label, origin: o, surface: s } of cases) {
            const scan = scanLidar(o.x, o.y, s);
            const c = coverageOf(s, scan.stretches);
            const covered = (e: number, x: number, y: number) => {
                const p = paramOnEdge(s, e, x, y);
                return c.covered(s.edgeLoop[e]).some(([a, b]) => p >= a - 1e-6 && p <= b + 1e-6);
            };
            const sparse = getRayDirections(scan.numRays);
            for (let i = 0; i < scan.numRays; i++) {
                const e = scan.hitEdge[i];
                if (e >= 0) expect(covered(e, o.x + sparse[i * 2] * scan.hitT[i], o.y + sparse[i * 2 + 1] * scan.hitT[i]), `${label} ray ${i}`).toBe(true);
            }
            let hits = 0, inside = 0;
            for (let i = 0; i < dense; i++) {
                const dx = dirs[i * 2], dy = dirs[i * 2 + 1];
                if (!s.collision.grid!.raycast(o.x, o.y, dx, dy, LidarConfig.maxRadius, hit) || hit.t >= LidarConfig.maxRadius) continue;
                hits++;
                if (covered(hit.index, o.x + dx * hit.t, o.y + dy * hit.t)) inside++;
            }
            worst = Math.min(worst, inside / hits);
        }
        expect(worst).toBeGreaterThan(0.99); // 0.995 on these caves (the same-edge glows reached 0.69-0.93)
    });

    it('draws almost nothing that is hidden from the origin (only slivers behind sub-ray corners)', () => {
        const hit: GridRayHit = { t: 0, index: 0 };
        let total = 0, hidden = 0;
        for (const { origin: o, surface: s } of cases) {
            const { stretches } = scanLidar(o.x, o.y, s);
            const ranges: number[] = [];
            for (const st of stretches) {
                ranges.length = 0;
                stretchRanges(s, st, ranges);
                for (let r = 0; r < ranges.length; r += 2) {
                    const pts = traceLoopInterval(s, st.loop, ranges[r], ranges[r + 1]);
                    for (let m = 0; m + 1 < pts.length; m++) {
                        const len = Math.hypot(pts[m + 1].x - pts[m].x, pts[m + 1].y - pts[m].y);
                        const n = Math.max(1, Math.ceil(len / 0.02));
                        for (let q = 0; q < n; q++) {
                            const f = (q + 0.5) / n;
                            const dx = pts[m].x + (pts[m + 1].x - pts[m].x) * f - o.x;
                            const dy = pts[m].y + (pts[m + 1].y - pts[m].y) * f - o.y;
                            const d = Math.hypot(dx, dy);
                            total += len / n;
                            if (s.collision.grid!.raycast(o.x, o.y, dx / d, dy / d, d, hit) && hit.t < d - 1e-3) hidden += len / n;
                        }
                    }
                }
            }
        }
        // ~0.06% on these caves (a corner narrower than the 1° ray spacing pokes between two rays that both hit
        // the wall behind it); the same-edge glows drew ~1.2% hidden wall
        expect(hidden / total).toBeLessThan(0.002);
    });
});

describe('area reveal gradient (#123)', () => {
    const G: RevealGradient = { start: { color: 0xff0000, alpha: 1 }, end: { color: 0x000000, alpha: 0.2 } };

    it('is the start at the centre, the end at the radius and beyond, a lerp between', () => {
        expect(sampleRevealGradient(0, G)).toEqual(G.start);
        expect(sampleRevealGradient(1, G)).toEqual(G.end);
        expect(sampleRevealGradient(3, G)).toEqual(G.end);
        expect(sampleRevealGradient(NaN, G)).toEqual(G.start);
        const mid = sampleRevealGradient(0.5, G);
        expect(mid.alpha).toBeCloseTo(0.6, 9);
        expect(mid.color).toBe(0x800000);
    });

    it('grades each traced wall point by its distance from the reveal centre', () => {
        const s = polygonSurface(block(5, -10, 6, 10));
        const pts = traceGradientGlow(s, 0, 10, 10.5, 0, 0, 10, G); // face x = 5 from y = 0 to y = -0.5
        expect(pts.length).toBeGreaterThanOrEqual(2);
        for (const p of pts) {
            const want = sampleRevealGradient(Math.hypot(p.x, p.y) / 10, G);
            expect(p.alpha).toBeCloseTo(want.alpha, 9);
            expect(p.color).toBe(want.color);
        }
    });
});
