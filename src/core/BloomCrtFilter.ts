import { BufferImageSource, Filter, GlProgram, RendererType, Texture, TexturePool } from 'pixi.js';
import type { FilterSystem, RenderSurface } from 'pixi.js';
import { makeNoiseBytes, NOISE_SIZE, noiseShift } from './CrtNoise.ts';

/** PIXI's default filter vertex shader (the one pixi-filters exported), inlined with the Kawase blur (#150). */
const vertex = `in vec2 aPosition;
out vec2 vTextureCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;

vec4 filterVertexPosition( void )
{
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;

    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0*uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;

    return vec4(position, 0.0, 1.0);
}

vec2 filterTextureCoord( void )
{
    return aPosition * (uOutputFrame.zw * uInputSize.zw);
}

void main(void)
{
    gl_Position = filterVertexPosition();
    vTextureCoord = filterTextureCoord();
}
`;

/** One Kawase pass (pixi-filters' `KawaseBlurFilter` shader, inlined so the package can go, #150). */
const KAWASE_FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform vec2 uOffset;

void main(void)
{
    vec4 color = texture(uTexture, vec2(vTextureCoord.x - uOffset.x, vTextureCoord.y + uOffset.y));
    color += texture(uTexture, vec2(vTextureCoord.x + uOffset.x, vTextureCoord.y + uOffset.y));
    color += texture(uTexture, vec2(vTextureCoord.x + uOffset.x, vTextureCoord.y - uOffset.y));
    color += texture(uTexture, vec2(vTextureCoord.x - uOffset.x, vTextureCoord.y - uOffset.y));
    finalColor = color * 0.25;
}
`;

/**
 * Bloom and CRT in ONE filter. The world used to run `AdvancedBloomFilter` then `CRTFilter` as two filters in
 * a chain, which costs a separate full-resolution pass and an intermediate texture for the CRT. Merging them
 * removes that pass. Measured gain, same-session A/B on an iPad 7th gen: about 1 ms (21 -> 20 ms p50,
 * docs/perf-history.md); an earlier estimate of about 3 ms came from readings taken at different scene positions
 * and was wrong. The remaining filter cost is the bloom's own extract + blur passes.
 *
 * The maths is identical to pixi-filters' (the CRT shader reads its input once at the pixel's own coordinate;
 * `curvature` only changes the scanline phase, it does not resample), so the CRT operations are applied to the
 * bloom-combined colour in the same fragment shader:
 *
 *   extract bright pixels -> Kawase blur passes -> combine: `base * brightness + blur * bloomScale`, then CRT
 *   (noise, vignette, interlaced lines) on that colour.
 *
 * The bloom's blur can run at reduced resolution (`setBlurResolution(2, ...)`): the extract pass writes a
 * half-size texture, the Kawase passes run there at a quarter of the pixel cost and the combine upsamples it.
 * The filter's own `resolution` is untouched (lowering it would soften the whole world); only its private
 * intermediate textures are smaller. The extract averages the four full-resolution pixels each half-resolution
 * texel covers AFTER thresholding them, so a small bright pixel keeps its energy instead of being averaged
 * away before the threshold.
 *
 * #150: the CRT grain samples a 128x128 noise texture shifted every frame (no `sin` hash per pixel) and leaves alpha
 * alone (it used to add alpha to itself). It covers every pixel at full strength, darks included: fading it out over
 * the darks (JUICE-6) left the player's light flat, and the owner wants the grain texture (2026-12-10);
 * curvature maths only runs when curvature is on; the Kawase blur is inlined and ping-pongs between the two bloom
 * targets (no third pooled texture, no pixi-filters).
 *
 * `bloomEnabled` / `crtEnabled` switch each half off without touching the other (bloom off skips the extract
 * and blur passes entirely). The property names match `CRTFilter` and `AdvancedBloomFilter` so skins can be
 * applied with a plain `Object.assign`. WebGL only (the game never asks PIXI for WebGPU); on any other renderer
 * PIXI skips the filter.
 */

const EXTRACT_FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform float uThreshold;
uniform float uKnee;
uniform float uDownscale;
uniform vec4 uInputPixel;
uniform vec4 uInputClamp;

vec4 extractBright(vec2 coord) {
    vec4 color = texture(uTexture, clamp(coord, uInputClamp.xy, uInputClamp.zw));
    float _max = max(max(color.r, color.g), color.b);
    float _min = min(min(color.r, color.g), color.b);
    float brightness = (_max + _min) * 0.5;
    // Twin: ColorMath.bloomWeight. Knee 0 = the hard cutoff; a positive knee eases the glow in around the threshold
    float w = uKnee > 0.0
        ? smoothstep(uThreshold - uKnee, uThreshold + uKnee, brightness)
        : (brightness > uThreshold ? 1.0 : 0.0);
    return color * w;
}

void main() {
    if (uDownscale > 1.5) {
        // Output texel centre = corner of a 2x2 block of input pixels: threshold each pixel, then average
        vec2 o = uInputPixel.zw * 0.5;
        finalColor = 0.25 * (extractBright(vTextureCoord + vec2(-o.x, -o.y))
                           + extractBright(vTextureCoord + vec2( o.x, -o.y))
                           + extractBright(vTextureCoord + vec2(-o.x,  o.y))
                           + extractBright(vTextureCoord + vec2( o.x,  o.y)));
    } else {
        finalColor = extractBright(vTextureCoord);
    }
}
`;

const COMBINED_FRAGMENT = `
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;

uniform sampler2D uTexture;
uniform sampler2D uMapTexture;
uniform sampler2D uNoiseTexture;
uniform vec2 uNoiseShift;
uniform float uBloomOn;
uniform float uCrtOn;
uniform float uBloomScale;
uniform float uBrightness;
uniform float uHueSafe;
uniform vec4 uLine;
uniform vec2 uNoise;
uniform vec3 uVignette;
uniform float uSeed;
uniform float uTime;
uniform vec2 uDimensions;
uniform vec2 uDrain;

uniform vec4 uInputSize;

const float SQRT_2 = 1.414213;

float vignette(vec3 co, vec2 coord)
{
    float outter = SQRT_2 - uVignette[0] * SQRT_2;
    vec2 dir = vec2(0.5) - coord;
    dir.y *= uDimensions.y / uDimensions.x;
    float darker = clamp((outter - length(dir) * SQRT_2) / ( 0.00001 + uVignette[2] * SQRT_2), 0.0, 1.0);
    return darker + (1.0 - darker) * (1.0 - uVignette[1]);
}

float noise(vec2 coord)
{
    // One texel of the tiled noise texture per noiseSize x noiseSize block of pixels, shifted every frame
    vec2 block = floor(coord * uInputSize.xy / uNoise[1]);
    return (texture(uNoiseTexture, (block + uNoiseShift + 0.5) / ${NOISE_SIZE}.0).r - 0.5) * uNoise[0];
}

vec3 interlaceLines(vec3 co, vec2 coord)
{
    vec3 color = co;

    float curvature = uLine[0];
    float lineWidth = uLine[1];
    float lineContrast = uLine[2];
    float verticalLine = uLine[3];

    vec2 dir = vec2(coord * uInputSize.xy / uDimensions - 0.5);

    float _c = 1.;
    vec2 uv = dir;
    if (curvature > 0.)
    {
        _c = curvature;
        uv = dir * (length(dir * dir) * 0.25 * _c * _c + 0.935 * _c);
    }
    float v = verticalLine > 0.5 ? uv.x * uDimensions.x : uv.y * uDimensions.y;
    v *= min(1.0, 2.0 / lineWidth ) / _c;
    float j = 1. + cos(v * 1.2 - uTime) * 0.5 * lineContrast;
    color *= j;

    float segment = verticalLine > 0.5 ? mod((dir.x + .5) * uDimensions.x, 4.) : mod((dir.y + .5) * uDimensions.y, 4.);
    color *= 0.99 + ceil(segment) * 0.015;

    return color;
}

void main(void)
{
    finalColor = texture(uTexture, vTextureCoord);

    // Bloom combine (AdvancedBloomFilter): base * brightness + blurred bright pixels * bloomScale
    if (uBloomOn > 0.5)
    {
        finalColor.rgb *= uBrightness;
        finalColor += vec4(texture(uMapTexture, vTextureCoord).rgb * uBloomScale, 0.0);
        // Overbright pixels are clamped to 1 BEFORE the CRT darkens them (vignette, scanlines), as the old two-filter
        // chain's 8-bit texture did. Hue-safe (the default, twin: ColorMath.bloomClip): an overbright colour is scaled
        // down by its brightest channel instead, so its hue holds. A per-channel clamp turned two overlapping glows
        // (the orb on a Sentry, a torch, a Stalker's halo) into one white blob that "bled" them together.
        if (uHueSafe > 0.5)
        {
            float peak = max(max(finalColor.r, finalColor.g), finalColor.b);
            if (peak > 1.0) finalColor.rgb /= peak;
            finalColor = clamp(finalColor, 0.0, 1.0);
        }
        else finalColor = clamp(finalColor, 0.0, 1.0);
    }

    // Critical light (#255): drain the colour toward grey and dim it as the player's light nears out
    if (uDrain.x > 0.0 || uDrain.y > 0.0)
    {
        float luma = dot(finalColor.rgb, vec3(0.299, 0.587, 0.114));
        finalColor.rgb = mix(finalColor.rgb, vec3(luma), uDrain.x) * (1.0 - uDrain.y);
    }

    // CRT (CRTFilter), applied to the bloom-combined colour
    if (uCrtOn > 0.5)
    {
        vec2 coord = vTextureCoord * uInputSize.xy / uDimensions;

        if (uNoise[0] > 0.0 && uNoise[1] > 0.0)
        {
            // Grain on every pixel at full strength (the owner's look); colour only, alpha untouched
            finalColor.rgb += vec3(noise(vTextureCoord));
        }

        if (uVignette[0] > 0.)
        {
            float v = vignette(finalColor.rgb, coord);
            finalColor *= vec4(v, v, v, finalColor.a);
        }

        if (uLine[1] > 0.0)
        {
            finalColor = vec4(interlaceLines(finalColor.rgb, vTextureCoord), finalColor.a);
        }
    }
}
`;

export interface BloomCrtFilterOptions {
    // Bloom (AdvancedBloomFilter names)
    threshold?: number;
    /** Half-width of the soft threshold (0 = hard cutoff): see `ColorMath.bloomWeight`. */
    knee?: number;
    bloomScale?: number;
    brightness?: number;
    /** Kawase blur kernels, one full-resolution pass each. Must be contiguous (0,1,2,3...): see FiltersConfig. */
    kernels?: readonly number[];
    // CRT (CRTFilter names)
    curvature?: number;
    lineWidth?: number;
    lineContrast?: number;
    verticalLine?: boolean;
    noise?: number;
    noiseSize?: number;
    seed?: number;
    time?: number;
    vignetting?: number;
    vignettingAlpha?: number;
    vignettingBlur?: number;
}

const DEFAULTS: Required<Omit<BloomCrtFilterOptions, 'kernels'>> = {
    threshold: 0.5, knee: 0, bloomScale: 1, brightness: 1,
    curvature: 1, lineWidth: 1, lineContrast: 0.25, verticalLine: false,
    noise: 0, noiseSize: 1, seed: 0, time: 0,
    vignetting: 0.3, vignettingAlpha: 1, vignettingBlur: 0.3,
};

function createExtractFilter(threshold: number, knee: number): Filter {
    return new Filter({
        glProgram: GlProgram.from({ vertex, fragment: EXTRACT_FRAGMENT, name: 'bloom-crt-extract' }),
        resources: { extractUniforms: {
            uThreshold: { value: threshold, type: 'f32' },
            uKnee: { value: knee, type: 'f32' },
            uDownscale: { value: 1, type: 'f32' },
        } },
        compatibleRenderers: RendererType.WEBGL,
    });
}

export class BloomCrtFilter extends Filter {
    /** Skip the bloom half (no extract / blur passes, no combine). */
    bloomEnabled = true;
    /**
     * Overbright bloom pixels keep their hue (scaled by their brightest channel) instead of clamping each channel to
     * white; false is the old clamp (the `?debug` Clip A/B). See `ColorMath.bloomClip`.
     */
    hueSafe = true;
    /** Skip the CRT half. */
    crtEnabled = true;

    bloomScale: number;
    brightness: number;
    /** Random seed for the CRT noise; the World re-seeds it every frame. */
    seed: number;
    time: number;

    private readonly extract: Filter;
    private readonly blur: Filter;
    private readonly blurOffset: Float32Array;
    private blurKernels: number[] = [0, 1, 2, 3];
    private blurPixelSize = 1;
    private readonly noiseTexture: Texture;
    /** 1 = full-resolution bloom; 2 = the blur runs at half resolution. */
    private downscale = 1;
    private readonly fx: {
        uBloomOn: number; uCrtOn: number; uBloomScale: number; uBrightness: number; uHueSafe: number;
        uLine: Float32Array; uNoise: Float32Array; uVignette: Float32Array;
        uSeed: number; uTime: number; uDimensions: Float32Array; uDrain: Float32Array;
    };

    constructor(options: BloomCrtFilterOptions = {}) {
        const o = { ...DEFAULTS, ...options };
        super({
            glProgram: GlProgram.from({ vertex, fragment: COMBINED_FRAGMENT, name: 'bloom-crt-filter' }),
            resources: {
                postFxUniforms: {
                    uBloomOn: { value: 1, type: 'f32' },
                    uCrtOn: { value: 1, type: 'f32' },
                    uBloomScale: { value: o.bloomScale, type: 'f32' },
                    uBrightness: { value: o.brightness, type: 'f32' },
                    uHueSafe: { value: 1, type: 'f32' },
                    uLine: { value: new Float32Array(4), type: 'vec4<f32>' },
                    uNoise: { value: new Float32Array(2), type: 'vec2<f32>' },
                    uVignette: { value: new Float32Array(3), type: 'vec3<f32>' },
                    uSeed: { value: o.seed, type: 'f32' },
                    uTime: { value: o.time, type: 'f32' },
                    uDimensions: { value: new Float32Array(2), type: 'vec2<f32>' },
                    uDrain: { value: new Float32Array(2), type: 'vec2<f32>' },
                },
                uMapTexture: Texture.WHITE,
                uNoiseTexture: Texture.WHITE.source,
                noiseUniforms: { uNoiseShift: { value: new Float32Array(2), type: 'vec2<f32>' } },
            },
            compatibleRenderers: RendererType.WEBGL,
        });

        this.fx = this.resources.postFxUniforms.uniforms;
        this.bloomScale = o.bloomScale;
        this.brightness = o.brightness;
        this.seed = o.seed;
        this.time = o.time;

        this.extract = createExtractFilter(o.threshold, o.knee);
        this.blur = new Filter({
            glProgram: GlProgram.from({ vertex, fragment: KAWASE_FRAGMENT, name: 'bloom-crt-kawase' }),
            resources: { kawaseUniforms: { uOffset: { value: new Float32Array(2), type: 'vec2<f32>' } } },
            compatibleRenderers: RendererType.WEBGL,
        });
        this.blurOffset = this.blur.resources.kawaseUniforms.uniforms.uOffset;
        this.kernels = [...(options.kernels ?? [0, 1, 2, 3])];

        // Tiled single-channel grain; nearest so each texel stays one crisp block of noise
        const noiseSource = new BufferImageSource({
            resource: makeNoiseBytes(), width: NOISE_SIZE, height: NOISE_SIZE, format: 'r8unorm',
            addressMode: 'repeat', scaleMode: 'nearest', autoGenerateMipmaps: false,
        });
        this.noiseTexture = new Texture({ source: noiseSource });
        this.resources.uNoiseTexture = noiseSource;

        this.curvature = o.curvature;
        this.lineWidth = o.lineWidth;
        this.lineContrast = o.lineContrast;
        this.verticalLine = o.verticalLine;
        this.noise = o.noise;
        this.noiseSize = o.noiseSize;
        this.vignetting = o.vignetting;
        this.vignettingAlpha = o.vignettingAlpha;
        this.vignettingBlur = o.vignettingBlur;
    }

    override apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean): void {
        const fx = this.fx;
        fx.uDimensions[0] = input.frame.width;
        fx.uDimensions[1] = input.frame.height;
        fx.uSeed = this.seed;
        fx.uTime = this.time;
        fx.uCrtOn = this.crtEnabled ? 1 : 0;
        fx.uBloomOn = this.bloomEnabled ? 1 : 0;
        fx.uBloomScale = this.bloomScale;
        fx.uBrightness = this.brightness;
        fx.uHueSafe = this.hueSafe ? 1 : 0;
        noiseShift(this.seed, this.resources.noiseUniforms.uniforms.uNoiseShift);

        if (!this.bloomEnabled) {
            this.resources.uMapTexture = input.source; // bound but never sampled
            filterManager.applyFilter(this, input, output, clearMode);
            return;
        }

        // A texture with a smaller `resolution` has fewer pixels and the same uv layout, so the combine can sample
        // it with the input's own texture coordinates. Its logical frame is rounded UP to a multiple of the
        // downscale: PIXI's filter vertex shader maps a quad to clip space with the output frame's logical width
        // but the viewport is rounded to whole texels, so an odd frame (535 -> 268 texels = 536 logical) is
        // scaled by 268/535 instead of exactly 1/2 and every later pass samples it slightly off. That error
        // compounds over the blur passes and drifts up to a few pixels toward the bottom-right on odd canvases.
        const down = this.downscale;
        const res = input.source._resolution / down;
        const fw = Math.ceil(input.frame.width / down) * down;
        const fh = Math.ceil(input.frame.height / down) * down;
        const brightTarget = TexturePool.getOptimalTexture(fw, fh, res, false);
        this.extract.resources.extractUniforms.uniforms.uDownscale = down;
        this.extract.apply(filterManager, input, brightTarget, true);
        const bloomTarget = TexturePool.getOptimalTexture(fw, fh, res, false);
        const blurred = this.blurPasses(filterManager, brightTarget, bloomTarget);

        this.resources.uMapTexture = blurred.source;
        filterManager.applyFilter(this, input, output, clearMode);

        TexturePool.returnTexture(bloomTarget);
        TexturePool.returnTexture(brightTarget);
    }

    /** Also frees the extract and blur passes and the noise texture (none are shared). */
    override destroy(): void {
        this.extract.destroy();
        this.blur.destroy();
        this.noiseTexture.destroy(true);
        super.destroy();
    }

    /**
     * Critical-light drain (#255, pure `LightDrain`): `saturation` 0..1 pulls the colour toward grey, `darken` 0..1
     * dims it. Both 0 skips the step. Applied after the bloom combine, before the CRT.
     */
    setDrain(saturation: number, darken: number): void {
        this.fx.uDrain[0] = saturation;
        this.fx.uDrain[1] = darken;
    }

    // ---- bloom ---------------------------------------------------------------------------------------------

    get threshold(): number { return this.extract.resources.extractUniforms.uniforms.uThreshold; }
    set threshold(value: number) { this.extract.resources.extractUniforms.uniforms.uThreshold = value; }
    get knee(): number { return this.extract.resources.extractUniforms.uniforms.uKnee; }
    set knee(value: number) { this.extract.resources.extractUniforms.uniforms.uKnee = value; }

    get kernels(): number[] { return this.blurKernels; }
    set kernels(value: number[]) { this.blurKernels = value.length > 0 ? [...value] : [0]; }

    /**
     * The Kawase passes, ping-ponging between the two bloom targets (pixi-filters' `KawaseBlurFilter.apply` took a
     * third pooled texture for it). Same offsets: `(kernel + 0.5) * pixelSize` texels of the source. Returns the
     * target that holds the result: `a` after an even number of passes, `b` after an odd one.
     */
    private blurPasses(filterManager: FilterSystem, a: Texture, b: Texture): Texture {
        const uvX = this.blurPixelSize / a.source.width;
        const uvY = this.blurPixelSize / a.source.height;
        let source = a;
        let target = b;
        for (const kernel of this.blurKernels) {
            this.blurOffset[0] = (kernel + 0.5) * uvX;
            this.blurOffset[1] = (kernel + 0.5) * uvY;
            filterManager.applyFilter(this.blur, source, target, true);
            const done = target;
            target = source;
            source = done;
        }
        return source;
    }

    /**
     * Runs the bloom blur at `1 / downscale` of the resolution (1 or 2). `pixelSize` scales the Kawase offsets:
     * at half resolution, 2 makes them whole texels of the smaller texture and 1 keeps them in screen pixels
     * (sub-texel, which bilinear filtering handles). The shipped path passes the same four kernels at
     * `pixelSize` 1 (FiltersConfig.bloom.halfKernels, halfPixelSize), which keeps the full-resolution footprint;
     * `pixelSize` 2 with one pass fewer measured about 5x further from it and looks boxier.
     */
    setBlurResolution(downscale: 1 | 2, kernels: readonly number[], pixelSize: number = downscale): void {
        this.downscale = downscale;
        this.blurPixelSize = pixelSize;
        this.kernels = [...kernels];
    }

    // ---- CRT (same names / units as pixi-filters' CRTFilter) -------------------------------------------------

    get curvature(): number { return this.fx.uLine[0]; }
    set curvature(value: number) { this.fx.uLine[0] = value; }

    get lineWidth(): number { return this.fx.uLine[1]; }
    set lineWidth(value: number) { this.fx.uLine[1] = value; }

    get lineContrast(): number { return this.fx.uLine[2]; }
    set lineContrast(value: number) { this.fx.uLine[2] = value; }

    get verticalLine(): boolean { return this.fx.uLine[3] > 0.5; }
    set verticalLine(value: boolean) { this.fx.uLine[3] = value ? 1 : 0; }

    get noise(): number { return this.fx.uNoise[0]; }
    set noise(value: number) { this.fx.uNoise[0] = value; }

    get noiseSize(): number { return this.fx.uNoise[1]; }
    set noiseSize(value: number) { this.fx.uNoise[1] = value; }

    get vignetting(): number { return this.fx.uVignette[0]; }
    set vignetting(value: number) { this.fx.uVignette[0] = value; }

    get vignettingAlpha(): number { return this.fx.uVignette[1]; }
    set vignettingAlpha(value: number) { this.fx.uVignette[1] = value; }

    get vignettingBlur(): number { return this.fx.uVignette[2]; }
    set vignettingBlur(value: number) { this.fx.uVignette[2] = value; }
}
