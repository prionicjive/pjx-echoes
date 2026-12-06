export const FiltersConfig = {
    crt: {
        curvature: 0,
        lineWidth: 0.1,
        lineContrast: 0.1,
        vignetting: 0,
        vignettingAlpha: 1,
        vignettingBlur: 0.3,
        // CRT noise is added to every pixel (including black), so pure #000 is impossible while
        // noise > 0. Kept low so darks stay crisp.
        noise: 0.087,
        noiseSize: 1,
    },
    // Bloom half of BloomCrtFilter (same maths as pixi-filters' AdvancedBloomFilter): only pixels above
    // `threshold` bloom, so darks stay untouched.
    // `kernels` (fixed, applied after construction) are the Kawase blur passes: one pass each,
    // sampling 4 diagonal taps at (kernel + 0.5)px. They MUST be contiguous (0,1,2,3...) so the
    // summed offsets form an even lattice. Auto-generated kernels from `blur`/`quality` (e.g.
    // [8, 5.3, 2.7]) leave gaps and render as blocky, repeating squares around bright lights.
    // Cost: kernels.length passes + extract + composite. Wider glow = append the next integer
    // (e.g. [0,1,2,3,4]) at the price of one more full-res pass.
    // `threshold` and `bloomScale` are live-mutable and are what skins vary.
    // IMPORTANT: never set `resolution` below 1 on any filter in worldContainer.filters. PIXI
    // renders the whole filter chain at the MINIMUM resolution of all its filters, so a
    // half-res bloom blurs and shimmers the entire world.
    bloom: {
        threshold: 0.5,
        // Soft threshold half-width: 0 is the hard cutoff (the shipped look). `softKnee` is the `?debug` "Bloom cut soft"
        // A/B: a region crossing the threshold (two lights overlapping, a flicker) then glows in gradually.
        knee: 0,
        softKnee: 0.1,
        bloomScale: 1,
        brightness: 1,
        kernels: [0, 1, 2, 3],
        // Half-resolution blur (the shipped path): the extract pass writes a half-size texture and the blur
        // runs there at a quarter of the pixel cost; the combine upsamples it. The same four passes and the
        // same offsets in SCREEN pixels (`halfPixelSize` 1) keep the full-resolution footprint and spread, they
        // just sample it on a coarser grid (sub-texel offsets, which bilinear filtering handles). Measured
        // against the full-resolution glow this is about 5x closer than three passes at `halfPixelSize` 2
        // (mean error 0.125 vs 0.65), whose smaller pass count makes the Kawase footprint visibly boxier.
        // The filter's own `resolution` stays 1 (see the warning above); only its private intermediate
        // textures are smaller. Set `halfRes` to false to use the full-resolution `kernels` above.
        halfRes: true,
        halfKernels: [0, 1, 2, 3],
        halfPixelSize: 1,
    },
} as const;
