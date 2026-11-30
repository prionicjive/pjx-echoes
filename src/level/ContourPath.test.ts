import { describe, it, expect } from 'vitest';
import { traceContourLoops, maxLoopDistancePx } from './ContourPath';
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
    it('emits one closed path per loop with scaled lines and arcs', () => {
        const calls: unknown[][] = [];
        const rec = (name: string) => (...args: unknown[]) => { calls.push([name, ...args]); };
        const sink = { moveTo: rec('m'), lineTo: rec('l'), arc: rec('a'), closePath: rec('c') };
        expect(traceContourLoops(sink, [loop, { pieces: [], vertices: [], signedArea: 0 }], 10)).toBe(true);
        expect(calls).toEqual([
            ['m', 0, 0],
            ['l', 20, 0],
            ['a', 20, 10, 10, -Math.PI / 2, 0, false],
            ['a', 20, 10, 10, 0, -Math.PI, true],
            ['c'],
        ]);
    });

    it('returns false with no loops', () => {
        const noop = () => undefined;
        expect(traceContourLoops({ moveTo: noop, lineTo: noop, arc: noop, closePath: noop }, [], 16)).toBe(false);
    });
});

describe('maxLoopDistancePx', () => {
    it('measures the farthest vertex in pixels', () => {
        expect(maxLoopDistancePx([loop], { x: 0, y: 0 }, 10)).toBeCloseTo(Math.hypot(30, 10));
    });
});
