import type { ContourLoop } from '../utils/CaveContourUtils';

/**
 * The slice of PIXI.Graphics the tracer needs, so it can be unit-tested with a recording fake.
 * Deliberately has no `arc`: see `traceContourLoops`.
 */
export interface PathSink {
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    closePath(): unknown;
}

/** Chord density of the stroked outline: finer than the physics contour (Config.Contour.chordsPerQuarter), still cheap. */
const OUTLINE_CHORDS_PER_QUARTER = 8;

/**
 * Adds every contour loop to `g` as one continuous closed path (lines + arcs, scaled to pixels).
 * Returns true if anything was traced, so the caller knows whether to stroke. Shared by the wall rim
 * and the Sentry map reveal so both draw the exact same outline.
 *
 * Arcs are emitted as chords, never through PIXI's `arc()`: stroking `arc()` puts NaN vertices into the
 * stroke geometry. Desktop and iPad GPUs drop those triangles, but at least one Android phone GPU drew
 * them as lines fanning out from the origin during the map reveal. Intermediate chord points come from
 * the angles; the last point is the piece's exact `b`, so pieces join without float seams.
 */
export function traceContourLoops(g: PathSink, loops: readonly ContourLoop[], ppm: number): boolean {
    let traced = false;
    for (const loop of loops) {
        const first = loop.pieces[0];
        if (!first) continue;
        g.moveTo(first.a.x * ppm, first.a.y * ppm);
        for (const p of loop.pieces) {
            if (p.kind === 'arc') {
                const sweep = p.endAngle - p.startAngle;
                const n = Math.max(2, Math.ceil((Math.abs(sweep) / (Math.PI / 2)) * OUTLINE_CHORDS_PER_QUARTER));
                for (let i = 1; i < n; i++) {
                    const angle = p.startAngle + sweep * (i / n);
                    g.lineTo((p.center.x + Math.cos(angle) * p.radius) * ppm, (p.center.y + Math.sin(angle) * p.radius) * ppm);
                }
            }
            g.lineTo(p.b.x * ppm, p.b.y * ppm);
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
