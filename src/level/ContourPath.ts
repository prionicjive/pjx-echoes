import type { ContourLoop } from '../utils/CaveContourUtils';

/** The slice of PIXI.Graphics the tracer needs, so it can be unit-tested with a recording fake. */
export interface PathSink {
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    arc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): unknown;
    closePath(): unknown;
}

/**
 * Adds every contour loop to `g` as one continuous closed path (true lines + arcs, scaled to pixels).
 * Returns true if anything was traced, so the caller knows whether to stroke. Shared by the wall rim
 * and the Sentry map reveal so both draw the exact same outline.
 */
export function traceContourLoops(g: PathSink, loops: readonly ContourLoop[], ppm: number): boolean {
    let traced = false;
    for (const loop of loops) {
        const first = loop.pieces[0];
        if (!first) continue;
        g.moveTo(first.a.x * ppm, first.a.y * ppm);
        for (const p of loop.pieces) {
            if (p.kind === 'line') g.lineTo(p.b.x * ppm, p.b.y * ppm);
            else g.arc(p.center.x * ppm, p.center.y * ppm, p.radius * ppm, p.startAngle, p.endAngle, p.endAngle < p.startAngle);
        }
        g.closePath();
        traced = true;
    }
    return traced;
}

/** Largest distance from `origin` to any tessellated loop vertex (pixels), at least 1. */
export function maxLoopDistancePx(loops: readonly ContourLoop[], originPx: { x: number; y: number }, ppm: number): number {
    let maxSq = 1;
    for (const loop of loops) {
        for (const v of loop.vertices) {
            const dx = v.x * ppm - originPx.x;
            const dy = v.y * ppm - originPx.y;
            maxSq = Math.max(maxSq, dx * dx + dy * dy);
        }
    }
    return Math.sqrt(maxSq);
}
