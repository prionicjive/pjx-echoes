// Frozen copy of the LIDAR scan as LidarPulse did it before LidarScan (gather a ±maxRadius box, linear
// raySegmentT over every nearby edge, group consecutive hits by a float-coordinate string key). Test-only:
// the parity oracle for LidarScan and the "before" row of the pulse benchmark. Do not "fix" it; its quirks
// (first/last group merged across a no-hit gap, hit at exactly maxRadius ignored) are the behavior pinned.
import { LidarConfig } from '../config/LidarConfig';
import { CollisionUtils } from '../utils/CollisionUtils';
import { ColorUtils } from '../utils/ColorUtils';
import { getRayDirections } from '../utils/LightPolygon';
import { gatherNearbySegments, type LightCollisionData } from '../utils/SpatialGrid';
import type { Point, Segment } from '../utils/types';

export interface LegacyRayHit {
    angle: number;
    hitDistance: number;       // meters from origin (or maxRadius if no wall hit)
    hitPoint: Point;           // world meters
    hitSegment: Segment | null; // null if ray reached maxRadius without hitting a wall
}

export interface LegacyGlow {
    points: { position: Point; color: number }[];
    triggerRadius: number;
    normal: { x: number; y: number };
}

function legacySampleGradient(t: number): number {
    const stops = LidarConfig.colorGradient;
    if (t <= stops[0].t) return stops[0].color;
    if (t >= stops[stops.length - 1].t) return stops[stops.length - 1].color;

    for (let i = 0; i < stops.length - 1; i++) {
        if (t >= stops[i].t && t <= stops[i + 1].t) {
            const localT = (t - stops[i].t) / (stops[i + 1].t - stops[i].t);
            return ColorUtils.lerp(stops[i].color, stops[i + 1].color, localT);
        }
    }
    return stops[stops.length - 1].color;
}

/** The old `LidarPulse` constructor's scan: per-ray hits and the glows, sorted by trigger radius. */
export function legacyLidarScan(origin: Point, collision: LightCollisionData): { rays: LegacyRayHit[]; glows: LegacyGlow[] } {
    const rays = castAllRays(origin, collision);
    const glows = buildEdgeGlowSegments(origin, rays);
    glows.sort((a, b) => a.triggerRadius - b.triggerRadius);
    return { rays, glows };
}

function castAllRays(origin: Point, collision: LightCollisionData): LegacyRayHit[] {
    const maxR = LidarConfig.maxRadius;
    const numRays = LidarConfig.numRays;
    const ox = origin.x;
    const oy = origin.y;

    const nearbyEdges: Segment[] = [];
    const nearbyCount = gatherNearbySegments(
        collision,
        { minX: ox - maxR, maxX: ox + maxR, minY: oy - maxR, maxY: oy + maxR },
        nearbyEdges
    );

    const dirs = getRayDirections(numRays);
    const results: LegacyRayHit[] = [];

    for (let i = 0; i < numRays; i++) {
        const dx = dirs[i * 2];
        const dy = dirs[i * 2 + 1];

        let closestDist = maxR;
        let closestSeg: Segment | null = null;

        for (let s = 0; s < nearbyCount; s++) {
            const seg = nearbyEdges[s];
            const t = CollisionUtils.raySegmentT(ox, oy, dx, dy, seg.a.x, seg.a.y, seg.b.x, seg.b.y, closestDist);
            if (t >= 0 && t < closestDist) {
                closestDist = t;
                closestSeg = seg;
            }
        }

        results.push({
            angle: (i / numRays) * Math.PI * 2,
            hitDistance: closestDist,
            hitPoint: { x: ox + dx * closestDist, y: oy + dy * closestDist },
            hitSegment: closestSeg,
        });
    }

    return results;
}

function buildEdgeGlowSegments(origin: Point, rayData: LegacyRayHit[]): LegacyGlow[] {
    const maxR = LidarConfig.maxRadius;
    const segments: LegacyGlow[] = [];
    const numRays = rayData.length;
    if (numRays === 0) return segments;

    const segKey = (seg: Segment | null): string => {
        if (!seg) return '';
        return `${seg.a.x},${seg.a.y}-${seg.b.x},${seg.b.y}`;
    };

    // Collect groups of consecutive rays hitting the same segment
    interface RayGroup { seg: Segment; indices: number[] }
    const groups: RayGroup[] = [];
    let currentGroup: RayGroup | null = null;

    for (let i = 0; i < numRays; i++) {
        const ray = rayData[i];
        if (!ray.hitSegment) {
            currentGroup = null;
            continue;
        }
        const key = segKey(ray.hitSegment);
        if (!currentGroup || segKey(currentGroup.seg) !== key) {
            currentGroup = { seg: ray.hitSegment, indices: [] };
            groups.push(currentGroup);
        }
        currentGroup.indices.push(i);
    }

    // Handle wrap-around: if first and last groups hit the same segment, merge
    if (groups.length >= 2) {
        const first = groups[0];
        const last = groups[groups.length - 1];
        if (segKey(first.seg) === segKey(last.seg)) {
            first.indices = [...last.indices, ...first.indices];
            groups.pop();
        }
    }

    // Computes the outward unit normal of a wall segment (pointing toward open space / origin)
    const outwardNormal = (seg: Segment): { x: number; y: number } => {
        const sdx = seg.b.x - seg.a.x;
        const sdy = seg.b.y - seg.a.y;
        const sLen = Math.sqrt(sdx * sdx + sdy * sdy);
        if (sLen === 0) return { x: 0, y: -1 };
        const n1x = -sdy / sLen;
        const n1y =  sdx / sLen;
        const midX = (seg.a.x + seg.b.x) / 2;
        const midY = (seg.a.y + seg.b.y) / 2;
        const dot = n1x * (origin.x - midX) + n1y * (origin.y - midY);
        return dot >= 0 ? { x: n1x, y: n1y } : { x: -n1x, y: -n1y };
    };

    // For each group, emit 2-point sub-segments per consecutive pair
    for (const group of groups) {
        const { seg, indices } = group;

        if (indices.length === 1) {
            // Single-ray hit: extend slightly along the segment direction
            const ray = rayData[indices[0]];
            const color = legacySampleGradient(ray.hitDistance / maxR);
            const sdx = seg.b.x - seg.a.x;
            const sdy = seg.b.y - seg.a.y;
            const sLen = Math.sqrt(sdx * sdx + sdy * sdy);
            if (sLen > 0) {
                const eps = 0.05; // 5cm
                const nx = (sdx / sLen) * eps;
                const ny = (sdy / sLen) * eps;
                segments.push({
                    points: [
                        { position: { x: ray.hitPoint.x - nx, y: ray.hitPoint.y - ny }, color },
                        { position: { x: ray.hitPoint.x + nx, y: ray.hitPoint.y + ny }, color },
                    ],
                    triggerRadius: ray.hitDistance,
                    normal: outwardNormal(seg),
                });
            }
            continue;
        }

        // Create one 2-point sub-segment per consecutive pair
        for (let j = 0; j < indices.length - 1; j++) {
            const rayA = rayData[indices[j]];
            const rayB = rayData[indices[j + 1]];
            const colorA = legacySampleGradient(rayA.hitDistance / maxR);
            const colorB = legacySampleGradient(rayB.hitDistance / maxR);
            const trigger = Math.max(rayA.hitDistance, rayB.hitDistance);

            segments.push({
                points: [
                    { position: { ...rayA.hitPoint }, color: colorA },
                    { position: { ...rayB.hitPoint }, color: colorB },
                ],
                triggerRadius: trigger,
                normal: outwardNormal(seg),
            });
        }
    }

    return segments;
}

/** The old `LidarPulse.renderArc` run finder: runs of ray indices with `hitDistance >= radius`, wrap run first. */
export function legacyArcRuns(rayData: { hitDistance: number }[], currentRadius: number): number[][] {
    const numRays = rayData.length;
    const runs: number[][] = [];
    let currentRun: number[] | null = null;

    for (let i = 0; i < numRays; i++) {
        if (rayData[i].hitDistance >= currentRadius) {
            if (!currentRun) currentRun = [];
            currentRun.push(i);
        } else {
            if (currentRun) {
                runs.push(currentRun);
                currentRun = null;
            }
        }
    }
    if (currentRun) runs.push(currentRun);

    // Handle wrap-around: merge last and first run if both start/end at edges
    if (runs.length >= 2) {
        const first = runs[0];
        const last = runs[runs.length - 1];
        if (first[0] === 0 && last[last.length - 1] === numRays - 1) {
            runs[0] = [...last, ...first];
            runs.pop();
        }
    }
    return runs;
}
