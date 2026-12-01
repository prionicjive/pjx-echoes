import type { ContourLoop } from '../utils/CaveContourUtils';

/** The slice of PIXI.Graphics the tracer needs, so it can be unit-tested with a recording fake. */
export interface PathSink {
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    arc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number, counterclockwise?: boolean): unknown;
    closePath(): unknown;
}

/** How arcs are emitted: `chords` (default) as straight segments we tessellate ourselves, `native` via the sink's `arc()`. */
export type ArcMode = 'chords' | 'native';

/** Chord density of the stroked outline: finer than the physics contour (Config.Contour.chordsPerQuarter), still cheap. */
const OUTLINE_CHORDS_PER_QUARTER = 8;

/**
 * Adds every contour loop to `g` as one continuous closed path (lines + arcs, scaled to pixels).
 * Returns true if anything was traced, so the caller knows whether to stroke. Shared by the wall rim
 * and the Sentry map reveal so both draw the exact same outline.
 *
 * Arcs are emitted as chords by default: stroking PIXI's own `arc()` produced NaN vertices in the stroke
 * geometry (desktop GPUs drop those triangles, at least one phone GPU draws them as lines from the
 * origin). Intermediate chord points come from the angles; the last point is the piece's exact `b`, so
 * pieces join without float seams.
 */
export function traceContourLoops(g: PathSink, loops: readonly ContourLoop[], ppm: number, arcs: ArcMode = 'chords'): boolean {
    let traced = false;
    for (const loop of loops) {
        const first = loop.pieces[0];
        if (!first) continue;
        g.moveTo(first.a.x * ppm, first.a.y * ppm);
        for (const p of loop.pieces) {
            if (p.kind === 'line') {
                g.lineTo(p.b.x * ppm, p.b.y * ppm);
            } else if (arcs === 'native') {
                g.arc(p.center.x * ppm, p.center.y * ppm, p.radius * ppm, p.startAngle, p.endAngle, p.endAngle < p.startAngle);
            } else {
                const sweep = p.endAngle - p.startAngle;
                const n = Math.max(2, Math.ceil((Math.abs(sweep) / (Math.PI / 2)) * OUTLINE_CHORDS_PER_QUARTER));
                for (let i = 1; i < n; i++) {
                    const angle = p.startAngle + sweep * (i / n);
                    g.lineTo((p.center.x + Math.cos(angle) * p.radius) * ppm, (p.center.y + Math.sin(angle) * p.radius) * ppm);
                }
                g.lineTo(p.b.x * ppm, p.b.y * ppm);
            }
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
