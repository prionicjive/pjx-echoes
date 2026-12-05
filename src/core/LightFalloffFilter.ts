import { Filter, GlProgram, Matrix, RendererType, UniformGroup } from 'pixi.js';
import type { FilterSystem, RenderSurface, Sprite, Texture } from 'pixi.js';
import { Config } from '../config/Config.ts';

const VERTEX = `in vec2 aPosition;

out vec2 vTextureCoord;
out vec2 vMaskCoord;

uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform mat3 uMaskMatrix;

void main(void)
{
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    gl_Position = vec4(position, 0.0, 1.0);

    vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
    vMaskCoord = (uMaskMatrix * vec3(vTextureCoord, 1.0)).xy;
}
`;

const FRAGMENT = `in vec2 vTextureCoord;
in vec2 vMaskCoord;

uniform sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform float uFadeStart;
uniform float uFadeEnd;
uniform float uInvPeak;

out vec4 finalColor;

void main(void)
{
    // Outside the lightmap is unlit
    float inside = step(0.0, vMaskCoord.x) * step(0.0, vMaskCoord.y)
        * step(vMaskCoord.x, 1.0) * step(vMaskCoord.y, 1.0);
    vec4 light = texture(uMaskTexture, vMaskCoord);
    // Brightest channel, not red (PIXI's alpha mask) or alpha: every skin's light tint counts the same.
    // Normalised by the player light's current peak (HardcoreMask.maskAlpha is the JS twin of this line)
    float lum = max(max(light.r, light.g), light.b) * uInvPeak;
    float a = smoothstep(uFadeStart, uFadeEnd, lum) * inside;
    finalColor = texture(uTexture, vTextureCoord) * a;
}
`;

/**
 * Hardcore Mode's soft player-view mask: fades the filtered container (the entity layers) by the brightness of
 * the lightmap, which in Hardcore Mode holds only the player light and the non-player light inside it
 * (`LightRenderPipeline`). Entities therefore follow the player light's radial gradient, radius flicker and
 * line-of-sight polygon instead of a hard stencil edge. Brightness is divided by the player light's current
 * peak (`peak()`, see `HardcoreMask`), so a low spawn alpha or an Anti sting never dims the orb.
 *
 * Replaces PIXI's sprite alpha mask, which multiplies by the mask's red channel only and would never reach full
 * opacity under a 0.6-peak gradient. Mapping filter coordinates onto the lightmap uses
 * `FilterSystem.calculateSpriteMatrix` with the lightmap sprite (as PIXI's own MaskFilter does), so camera zoom
 * (the sprite's parent is scaled by 1 / zoom), the `?debug` lightmap scale (texture smaller than the sprite) and
 * nesting under the world's Bloom / CRT filter all resolve through the sprite's world transform. The texture is
 * re-read on every apply, so a lightmap recreated on resize is never held. Resolution stays the default 1.
 */
export class LightFalloffFilter extends Filter {
    private readonly maskMatrix: Matrix;
    private readonly falloffUniforms: { uInvPeak: number };
    private boundTexture: Texture;

    /** `peak` returns the player light's current lightmap peak (`LightRenderPipeline.getHardcorePeak`). */
    constructor(private readonly lightmapSprite: Sprite, private readonly peak: () => number) {
        const maskMatrix = new Matrix();
        const falloffUniforms = new UniformGroup({
            uMaskMatrix: { value: maskMatrix, type: 'mat3x3<f32>' },
            uFadeStart: { value: Config.Hardcore.maskFadeStart, type: 'f32' },
            uFadeEnd: { value: Config.Hardcore.maskFadeEnd, type: 'f32' },
            uInvPeak: { value: 1, type: 'f32' },
        });
        super({
            glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'light-falloff-filter' }),
            resources: {
                falloffUniforms,
                uMaskTexture: lightmapSprite.texture.source,
            },
            compatibleRenderers: RendererType.WEBGL,
        });
        this.maskMatrix = maskMatrix;
        this.falloffUniforms = falloffUniforms.uniforms;
        this.boundTexture = lightmapSprite.texture;
    }

    override apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean): void {
        const texture = this.lightmapSprite.texture;
        if (texture !== this.boundTexture) {
            this.boundTexture = texture;
            this.resources.uMaskTexture = texture.source;
        }
        this.falloffUniforms.uInvPeak = 1 / this.peak();
        filterManager.calculateSpriteMatrix(this.maskMatrix, this.lightmapSprite);
        filterManager.applyFilter(this, input, output, clearMode);
    }
}
