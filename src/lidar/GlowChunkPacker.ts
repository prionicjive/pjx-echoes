/**
 * Decides which retained-glow chunk the next glow is drawn into (pure; `LidarManager` owns the Graphics).
 *
 * Glows never change once drawn (while `LidarConfig.glowDuration` is 0), so each is stroked once into a chunk
 * and kept. Only the newest ("open") chunk is ever rebuilt by PIXI, so its size bounds the per-frame cost while
 * a pulse is still activating glows; sealed chunks are static geometry. A glow is never split across chunks,
 * and one bigger than the limit simply gets a chunk to itself.
 */
export class GlowChunkPacker {
    private chunk = -1;
    private used = 0;

    constructor(private readonly maxPerChunk: number) {}

    /** Chunk index for a glow of `size` sub-segments; `opened` is true when that chunk is new (create its Graphics). */
    place(size: number): { chunk: number; opened: boolean } {
        const opened = this.chunk < 0 || (this.used > 0 && this.used + size > this.maxPerChunk);
        if (opened) {
            this.chunk++;
            this.used = 0;
        }
        this.used += size;
        return { chunk: this.chunk, opened };
    }

    /** Level teardown: the next `place` opens chunk 0 again. */
    reset(): void {
        this.chunk = -1;
        this.used = 0;
    }
}
