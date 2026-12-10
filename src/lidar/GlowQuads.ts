import { lerpColor } from '../utils/ColorMath.ts';
import type { GlowPoint } from './LidarScan.ts';

/**
 * Growable vertex data for the retained LIDAR glow mesh (#152, PERF-2): 4 vertices per wall chord, positions in world
 * px (`positions`, x / y) and straight RGBA bytes (`colors`). Append-only for a level's lifetime, then `reset`.
 * Pure (no PIXI): `GlowMesh` uploads the used part.
 */
export class GlowQuadBuffer {
    positions: Float32Array;
    colors: Uint8Array;
    /** Quads written so far. */
    quads = 0;

    constructor(initialQuads = 1024) {
        this.positions = new Float32Array(initialQuads * 8);
        this.colors = new Uint8Array(initialQuads * 16);
    }

    get capacity(): number {
        return this.positions.length / 8;
    }

    /** Room for `more` quads (doubling, copying what is written). */
    reserve(more: number): void {
        const need = this.quads + more;
        if (need <= this.capacity) return;
        let cap = this.capacity;
        while (cap < need) cap *= 2;
        const positions = new Float32Array(cap * 8);
        positions.set(this.positions.subarray(0, this.quads * 8));
        const colors = new Uint8Array(cap * 16);
        colors.set(this.colors.subarray(0, this.quads * 16));
        this.positions = positions;
        this.colors = colors;
    }

    reset(): void {
        this.quads = 0;
    }
}

/**
 * Appends one glow's chords as quads, matching what `EdgeGlowSegment.render` strokes: each chord on its own with butt
 * ends, `thicknessPx` wide, shifted half a width toward open space (along each end's normal) so it sits on the wall
 * face, coloured at the chord's midpoint, alpha `alpha` x the mean of its ends' alphas. Chords with no alpha are
 * skipped. Returns the quads written.
 */
export function appendGlowQuads(
    out: GlowQuadBuffer,
    points: readonly GlowPoint[],
    ppm: number,
    thicknessPx: number,
    alpha: number,
): number {
    if (alpha <= 0 || points.length < 2) return 0;
    out.reserve(points.length - 1);
    const half = thicknessPx * 0.5;
    const offset = thicknessPx * 0.5;
    const pos = out.positions;
    const col = out.colors;
    let written = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const pointAlpha = ((a.alpha ?? 1) + (b.alpha ?? 1)) * 0.5;
        if (pointAlpha <= 0) continue;
        const ax = a.x * ppm + a.nx * offset, ay = a.y * ppm + a.ny * offset;
        const bx = b.x * ppm + b.nx * offset, by = b.y * ppm + b.ny * offset;
        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len === 0) continue;
        // Perpendicular, half a stroke width
        const px = (-dy / len) * half, py = (dx / len) * half;

        const q = out.quads;
        const p = q * 8;
        pos[p] = ax + px; pos[p + 1] = ay + py;
        pos[p + 2] = bx + px; pos[p + 3] = by + py;
        pos[p + 4] = bx - px; pos[p + 5] = by - py;
        pos[p + 6] = ax - px; pos[p + 7] = ay - py;

        const color = lerpColor(a.color, b.color, 0.5);
        const r = (color >> 16) & 0xff, g = (color >> 8) & 0xff, bl = color & 0xff;
        const al = Math.round(Math.min(1, alpha * pointAlpha) * 255);
        const c = q * 16;
        for (let v = 0; v < 4; v++) {
            col[c + v * 4] = r; col[c + v * 4 + 1] = g; col[c + v * 4 + 2] = bl; col[c + v * 4 + 3] = al;
        }
        out.quads++;
        written++;
    }
    return written;
}

/** Indices for `quads` quads (two triangles each, 0-1-2 and 0-2-3), extended in place when `existing` is too short. */
export function quadIndices(existing: Uint32Array, quads: number): Uint32Array {
    if (existing.length >= quads * 6) return existing;
    let cap = Math.max(6, existing.length);
    while (cap < quads * 6) cap *= 2;
    const out = new Uint32Array(cap);
    out.set(existing);
    for (let q = existing.length / 6; q < cap / 6; q++) {
        const v = q * 4, i = q * 6;
        out[i] = v; out[i + 1] = v + 1; out[i + 2] = v + 2;
        out[i + 3] = v; out[i + 4] = v + 2; out[i + 5] = v + 3;
    }
    return out;
}
