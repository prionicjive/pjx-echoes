import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import type { Container, Texture } from 'pixi.js';
import { Config } from '../config/Config';
import { MotesConfig } from '../config/MotesConfig';

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition; // home, world px

out vec4 vColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

uniform sampler2D uLightmap;
uniform vec4  uView; // xy = the view's top-left corner in world px, z = zoom
uniform vec2  uLightmapSize;
uniform float uTime;
uniform float uDrift;
uniform vec2  uSizes;
uniform vec2  uLit;
uniform float uAlpha;

float hash(float n) {
    return fract(sin(n) * 43758.5453);
}

void main() {
    float id = float(gl_VertexID % 8192);
    vec4 pick = vec4(hash(id + 0.1), hash(id + 0.3), hash(id + 0.5), hash(id + 0.7));

    // Each half moves up to half the drift: the first with its neighbours, like slow air, the second on its own.
    vec2 air = sin(aPosition.yx * vec2(0.021, 0.017) + uTime * vec2(0.23, 0.19));
    vec2 own = sin(uTime * (0.25 + 0.35 * pick.xy) + pick.zw * 6.2832);
    vec2 pos = aPosition + (air + own) * 0.5 * uDrift;

    // The lightmap covers the screen, so the light on a mote is one read, and a mote in the dark costs no pixels.
    vec2 lightAt = (pos - uView.xy) * uView.z / uLightmapSize;
    vec3 light = textureLod(uLightmap, lightAt, 0.0).rgb;
    float brightness = max(light.r, max(light.g, light.b));
    bool onScreen = all(greaterThanEqual(lightAt, vec2(0.0))) && all(lessThanEqual(lightAt, vec2(1.0)));
    float lit = onScreen ? smoothstep(uLit.x, uLit.y, brightness) : 0.0;
    if (lit <= 0.0) {
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        gl_PointSize = 1.0;
        vColor = vec4(0.0);
        return;
    }

    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(pos, 1.0)).xy, 0.0, 1.0);

    // Never under two pixels, or drifting motes would flicker. Smaller ones get fainter instead.
    float size = mix(uSizes.x, uSizes.y, pick.x * pick.x) * uView.z;
    gl_PointSize = max(size, 2.0);
    float glint = 0.65 + 0.35 * sin(uTime * (0.5 + pick.y) + pick.w * 6.2832);
    float alpha = uAlpha * lit * glint * min(size * size / 4.0, 1.0);
    // The color of the light it floats in, paler.
    vColor = vec4(mix(light / max(brightness, 0.001), vec3(1.0), 0.35) * alpha, 0.0);
}
`;

const FRAGMENT = /* glsl */ `#version 300 es
in vec4 vColor;
out vec4 finalColor;

void main() {
    vec2 fromCenter = gl_PointCoord * 2.0 - 1.0;
    finalColor = vColor * max(1.0 - 0.8 * dot(fromCenter, fromCenter), 0.0);
}
`;

/**
 * A cave's persistent motes in one draw call. Each has a home in the cave and drifts around it; the vertex shader works
 * out both the drift and the light it stands in, so nothing is stepped or uploaded per frame, on screen or off.
 */
export class MoteLayer {
    readonly count: number;
    private readonly mesh: Mesh<Geometry, Shader>;
    private readonly homes: Buffer;
    private readonly view = new Float32Array(4);
    private readonly lightmapSize = new Float32Array(2);
    private readonly moteUniforms: { uTime: number };
    private lightmap: Texture;

    /** `homes`: `[x, y, ...]` in meters (`scatterMotes`). */
    constructor(homes: Float32Array, container: Container, lightmap: Texture) {
        this.count = homes.length / 2;
        this.lightmap = lightmap;
        this.homes = new Buffer({ data: homes.map(v => v * Config.PixelsPerMeter), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
        const geometry = new Geometry({
            attributes: { aPosition: { buffer: this.homes, format: 'float32x2' } },
            topology: 'point-list',
        });
        const moteUniforms = new UniformGroup({
            uView: { value: this.view, type: 'vec4<f32>' },
            uLightmapSize: { value: this.lightmapSize, type: 'vec2<f32>' },
            uTime: { value: 0, type: 'f32' },
            uDrift: { value: MotesConfig.drift, type: 'f32' },
            uSizes: { value: new Float32Array([MotesConfig.minSize, MotesConfig.maxSize]), type: 'vec2<f32>' },
            uLit: { value: new Float32Array([MotesConfig.litFrom, MotesConfig.litFull]), type: 'vec2<f32>' },
            uAlpha: { value: MotesConfig.alpha, type: 'f32' },
        });
        this.moteUniforms = moteUniforms.uniforms;
        const shader = new Shader({
            glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'motes' }),
            resources: { moteUniforms, uLightmap: lightmap.source },
        });
        this.mesh = new Mesh({ geometry, shader });
        this.mesh.blendMode = 'add';
        container.addChild(this.mesh);
    }

    set visible(visible: boolean) {
        this.mesh.visible = visible;
    }

    /** Every frame, after the lightmap is drawn. The lightmap texture is a new one after a resize. */
    update(deltaTime: number, corner: { x: number; y: number }, zoom: number, lightmap: Texture): void {
        this.moteUniforms.uTime += deltaTime;
        this.view[0] = corner.x;
        this.view[1] = corner.y;
        this.view[2] = zoom;
        this.lightmapSize[0] = lightmap.width;
        this.lightmapSize[1] = lightmap.height;
        if (lightmap !== this.lightmap) {
            this.lightmap = lightmap;
            this.mesh.shader!.resources.uLightmap = lightmap.source;
        }
    }

    destroy(): void {
        const { geometry, shader } = this.mesh;
        this.mesh.destroy();
        shader?.destroy();
        geometry.destroy();
        this.homes.destroy();
    }
}
