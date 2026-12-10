/**
 * Pure helpers for the CRT grain in `BloomCrtFilter` (#150, PERF-4 / JUICE-6). No PIXI.
 */

/** Side of the square single-channel noise texture (px). It tiles; a per-frame shift hides the repeat. */
export const NOISE_SIZE = 128;

/** Grain fades in over these luma values: pure black gets none, lit gradients get all of it (JUICE-6). */
export const GRAIN_LUMA_START = 0.02;
export const GRAIN_LUMA_FULL = 0.35;

/** Deterministic uniform bytes (mulberry32), so every build and screenshot draws the same grain pattern. */
export function makeNoiseBytes(size: number = NOISE_SIZE, seed = 0x9e3779b9): Uint8Array {
    const out = new Uint8Array(size * size);
    let a = seed >>> 0;
    for (let i = 0; i < out.length; i++) {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        out[i] = ((t ^ (t >>> 14)) >>> 0) >>> 24;
    }
    return out;
}

/** Whole-texel offset into the noise tile for a frame's random `seed` in [0, 1): a new pattern every frame. */
export function noiseShift(seed: number, out: Float32Array, size: number = NOISE_SIZE): void {
    const s = Math.floor(Math.abs(seed) * size * size) % (size * size);
    out[0] = s % size;
    out[1] = Math.floor(s / size);
}

/** JS twin of the combine shader's grain weight: `smoothstep(GRAIN_LUMA_START, GRAIN_LUMA_FULL, luma)`. */
export function grainWeight(luma: number): number {
    const t = Math.min(1, Math.max(0, (luma - GRAIN_LUMA_START) / (GRAIN_LUMA_FULL - GRAIN_LUMA_START)));
    return t * t * (3 - 2 * t);
}
