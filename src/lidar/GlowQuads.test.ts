import { describe, expect, it } from 'vitest';
import { appendGlowQuads, GlowQuadBuffer, quadIndices } from './GlowQuads.ts';
import type { GlowPoint } from './LidarScan.ts';

const pt = (x: number, y: number, color = 0xff0000, alpha?: number): GlowPoint => ({ x, y, nx: 0, ny: -1, color, alpha });

describe('appendGlowQuads (#152)', () => {
    it('one quad per chord, thickness wide, shifted half a width toward open space', () => {
        const buf = new GlowQuadBuffer(1);
        expect(appendGlowQuads(buf, [pt(0, 1), pt(1, 1)], 16, 2, 1)).toBe(1);
        // Chord from (0, 16) to (16, 16), shifted up 1 px (normal 0, -1), 2 px wide: y spans 14..16
        expect([...buf.positions.subarray(0, 8)]).toEqual([0, 16, 16, 16, 16, 14, 0, 14]);
        expect([...buf.colors.subarray(0, 4)]).toEqual([255, 0, 0, 255]);
    });

    it('colours each chord at its midpoint and multiplies the alphas', () => {
        const buf = new GlowQuadBuffer();
        appendGlowQuads(buf, [pt(0, 0, 0x000000, 1), pt(1, 0, 0x0000ff, 0)], 16, 2, 0.5);
        expect([...buf.colors.subarray(0, 4)]).toEqual([0, 0, 128, 64]);
    });

    it('skips chords with no alpha, and nothing at all for a zero glow alpha', () => {
        const buf = new GlowQuadBuffer();
        expect(appendGlowQuads(buf, [pt(0, 0, 0, 0), pt(1, 0, 0, 0), pt(2, 0)], 16, 2, 1)).toBe(1);
        expect(appendGlowQuads(buf, [pt(0, 0), pt(1, 0)], 16, 2, 0)).toBe(0);
        expect(buf.quads).toBe(1);
    });

    it('grows past its capacity and keeps what was written', () => {
        const buf = new GlowQuadBuffer(1);
        appendGlowQuads(buf, [pt(0, 0), pt(1, 0)], 16, 2, 1);
        const first = [...buf.positions.subarray(0, 8)];
        appendGlowQuads(buf, [pt(0, 2), pt(1, 2), pt(2, 2), pt(3, 2)], 16, 2, 1);
        expect(buf.quads).toBe(4);
        expect(buf.capacity).toBeGreaterThanOrEqual(4);
        expect([...buf.positions.subarray(0, 8)]).toEqual(first);
        buf.reset();
        expect(buf.quads).toBe(0);
    });
});

describe('quadIndices', () => {
    it('two triangles per quad, extended without touching earlier ones', () => {
        const a = quadIndices(new Uint32Array(0), 1);
        expect([...a.subarray(0, 6)]).toEqual([0, 1, 2, 0, 2, 3]);
        const b = quadIndices(a, 3);
        expect([...b.subarray(12, 18)]).toEqual([8, 9, 10, 8, 10, 11]);
        expect(quadIndices(b, 2)).toBe(b);
    });
});
