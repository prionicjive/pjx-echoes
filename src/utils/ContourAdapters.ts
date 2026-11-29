import * as planck from 'planck';
import type { PlainSegment } from './CaveContourUtils';
import type { Segment } from './types';

/** Bridges the pure contour output to the planck-based `Segment[]` contract used by physics/lighting/LIDAR. */
export function toPlanckSegments(edges: PlainSegment[]): Segment[] {
    return edges.map(e => ({ a: new planck.Vec2(e.a.x, e.a.y), b: new planck.Vec2(e.b.x, e.b.y) }));
}
