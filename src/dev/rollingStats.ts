/**
 * Allocation-free rolling statistics over the last `capacity` samples (default 120 frames), for the `?debug`
 * overlay. Pure: no imports, no DOM, no clock.
 *
 * - `push` is O(1) and touches only a preallocated ring buffer.
 * - `p50` / `p95` / `max` are computed when read (the overlay reads at 4 Hz): the window is copied into a
 *   preallocated scratch array, unused slots are padded with `Infinity` and the scratch is sorted in place,
 *   so no per-read allocation either. Percentiles use the nearest-rank definition: the value at sorted
 *   index `ceil(p * n) - 1`.
 * - An empty window reads as 0 (the overlay never shows NaN). `max` covers the current window only, so a
 *   spike ages out after `capacity` samples.
 */
export class RollingStats {
    private readonly ring: Float64Array;
    private readonly scratch: Float64Array;
    private next = 0;
    private filled = 0;

    constructor(readonly capacity: number = 120) {
        if (!Number.isInteger(capacity) || capacity < 1) {
            throw new RangeError(`RollingStats capacity must be a positive integer, got ${capacity}`);
        }
        this.ring = new Float64Array(capacity);
        this.scratch = new Float64Array(capacity);
    }

    /** Samples currently in the window (at most `capacity`). */
    get count(): number {
        return this.filled;
    }

    push(value: number): void {
        this.ring[this.next] = value;
        this.next = (this.next + 1) % this.capacity;
        if (this.filled < this.capacity) this.filled++;
    }

    p50(): number {
        return this.percentile(0.5);
    }

    p95(): number {
        return this.percentile(0.95);
    }

    max(): number {
        if (this.filled === 0) return 0;
        // Unfilled slots are never read: until the ring wraps they are the tail beyond `filled`
        let m = this.ring[0];
        for (let i = 1; i < this.filled; i++) if (this.ring[i] > m) m = this.ring[i];
        return m;
    }

    /** Fraction (0..1) of the samples in the window that are strictly above `threshold`; 0 when empty. */
    fractionAbove(threshold: number): number {
        if (this.filled === 0) return 0;
        let above = 0;
        for (let i = 0; i < this.filled; i++) if (this.ring[i] > threshold) above++;
        return above / this.filled;
    }

    reset(): void {
        this.next = 0;
        this.filled = 0;
    }

    private percentile(p: number): number {
        const n = this.filled;
        if (n === 0) return 0;
        // Until the ring wraps, the samples are exactly ring[0..n); after it, every slot is live
        for (let i = 0; i < n; i++) this.scratch[i] = this.ring[i];
        for (let i = n; i < this.capacity; i++) this.scratch[i] = Infinity;
        this.scratch.sort();
        return this.scratch[Math.max(0, Math.ceil(p * n) - 1)];
    }
}
