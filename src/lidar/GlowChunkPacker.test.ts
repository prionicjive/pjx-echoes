import { describe, expect, it } from 'vitest';
import { GlowChunkPacker } from './GlowChunkPacker';

describe('GlowChunkPacker', () => {
    it('opens chunk 0 for the first glow and keeps filling it', () => {
        const p = new GlowChunkPacker(10);
        expect(p.place(1)).toEqual({ chunk: 0, opened: true });
        expect(p.place(4)).toEqual({ chunk: 0, opened: false });
        expect(p.place(5)).toEqual({ chunk: 0, opened: false }); // exactly 10 used
    });

    it('opens a new chunk instead of overflowing, and never splits a glow', () => {
        const p = new GlowChunkPacker(10);
        p.place(8);
        expect(p.place(3)).toEqual({ chunk: 1, opened: true }); // 8 + 3 > 10
        expect(p.place(7)).toEqual({ chunk: 1, opened: false }); // 3 + 7 = 10
        expect(p.place(1)).toEqual({ chunk: 2, opened: true });
    });

    it('gives an oversized glow a chunk of its own', () => {
        const p = new GlowChunkPacker(10);
        expect(p.place(25)).toEqual({ chunk: 0, opened: true });
        expect(p.place(1)).toEqual({ chunk: 1, opened: true });
    });

    it('no chunk exceeds the limit unless a single glow does (8500 one-segment glows)', () => {
        const p = new GlowChunkPacker(800);
        const sizes = new Map<number, number>();
        for (let i = 0; i < 8500; i++) {
            const { chunk } = p.place(1);
            sizes.set(chunk, (sizes.get(chunk) ?? 0) + 1);
        }
        expect(sizes.size).toBe(Math.ceil(8500 / 800)); // 11 chunks
        expect(Math.max(...sizes.values())).toBe(800);
    });

    it('reset starts over at chunk 0', () => {
        const p = new GlowChunkPacker(2);
        p.place(2);
        p.place(2);
        p.reset();
        expect(p.place(1)).toEqual({ chunk: 0, opened: true });
    });
});
