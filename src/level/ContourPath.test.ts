import { describe, it, expect } from 'vitest';
import { traceContourLoops, maxLoopDistancePx, traceCircle } from './ContourPath';
import type { ContourLoop } from '../utils/CaveContourUtils';

const loop: ContourLoop = {
    pieces: [
        { kind: 'line', a: { x: 0, y: 0 }, b: { x: 2, y: 0 } },
        { kind: 'arc', a: { x: 2, y: 0 }, b: { x: 3, y: 1 }, center: { x: 2, y: 1 }, radius: 1, startAngle: -Math.PI / 2, endAngle: 0 },
        { kind: 'arc', a: { x: 3, y: 1 }, b: { x: 2, y: 2 }, center: { x: 2, y: 1 }, radius: 1, startAngle: 0, endAngle: -Math.PI },
    ],
    vertices: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 1 }, { x: 2, y: 2 }],
    signedArea: 1,
};

describe('traceContourLoops', () => {
    it('emits arcs as finite chords that start and end exactly on the piece endpoints', () => {
        const calls: ['m' | 'l' | 'c', ...number[]][] = [];
        const rec = (name: 'm' | 'l') => (...args: unknown[]) => { calls.push([name, ...(args as number[])]); };
        const sink = { moveTo: rec('m'), lineTo: rec('l'), closePath: () => { calls.push(['c']); } };
        expect(traceContourLoops(sink, [loop], 10)).toBe(true);

        expect(calls.flat().every(v => typeof v === 'string' || Number.isFinite(v))).toBe(true);
        expect(calls[0]).toEqual(['m', 0, 0]);
        expect(calls[1]).toEqual(['l', 20, 0]);
        expect(calls.at(-1)).toEqual(['c']);
        // Each arc ends exactly on its piece's `b` (first arc: (3,1), second: (2,2)), scaled by 10
        expect(calls).toContainEqual(['l', 30, 10]);
        expect(calls.at(-2)).toEqual(['l', 20, 20]);
        // A quarter arc gets 8 chords, a half arc 16: 1 + 8 + 16 line calls in total
        expect(calls.filter(c => c[0] === 'l')).toHaveLength(1 + 8 + 16);
        // Chord points stay on the circle (radius 1 m = 10 px around (20, 10))
        for (const c of calls.slice(2, -1)) expect(Math.hypot(c[1] - 20, c[2] - 10)).toBeCloseTo(10, 6);
    });

    it('returns false with no loops', () => {
        const noop = () => undefined;
        expect(traceContourLoops({ moveTo: noop, lineTo: noop, closePath: noop }, [], 16)).toBe(false);
    });
});

describe('maxLoopDistancePx', () => {
    it('measures the farthest vertex in pixels', () => {
        expect(maxLoopDistancePx([loop], { x: 0, y: 0 }, 10)).toBeCloseTo(Math.hypot(30, 10));
    });
});

describe('traceCircle', () => {
    const record = () => {
        const pts: { x: number; y: number }[] = [];
        let closed = 0;
        const push = (x: number, y: number) => { pts.push({ x, y }); };
        return { pts, closed: () => closed, sink: { moveTo: push, lineTo: push, closePath: () => { closed++; } } };
    };

    it('keeps a Depth 6 sized mask round: every chord within the sagitta budget, one closed path', () => {
        const r = 2200;
        const { pts, closed, sink } = record();
        const n = traceCircle(sink, 100, -50, r, 0.25);
        expect(pts).toHaveLength(n);
        expect(closed()).toBe(1);
        expect(n).toBeGreaterThan(200);
        for (const p of pts) expect(Math.hypot(p.x - 100, p.y + 50)).toBeCloseTo(r, 6);
        // Sagitta of one chord: r (1 - cos(pi / n))
        expect(r * (1 - Math.cos(Math.PI / n))).toBeLessThanOrEqual(0.25);
    });

    it('clamps the chord count for tiny and huge radii', () => {
        expect(traceCircle(record().sink, 0, 0, 0.1)).toBe(16);
        expect(traceCircle(record().sink, 0, 0, 0)).toBe(16);
        expect(traceCircle(record().sink, 0, 0, 1e7)).toBe(1024);
    });
});
