import { Buffer, BufferUsage, Color, Geometry, GlProgram, Mesh, Shader, UniformGroup } from 'pixi.js';
import type { Container, Texture } from 'pixi.js';
import { Config } from '../config/Config';
import type { LidarGradient } from '../config/LidarConfig';
import { MotesConfig } from '../config/MotesConfig';
import type { MoteField } from './MoteField';
import type { QueryBounds } from '../utils/SpatialGrid';
import { MAX_GLOWS } from './MoteWaves';

const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition; // home, meters
in vec2 aGlow;     // x = how brightly the pulse that hit it still lights it

out vec4 vColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

uniform sampler2D uLightmap;
uniform vec4  uView; // xy = the view's top-left corner in world px, z = zoom
uniform vec2  uLightmapSize;
uniform float uTime;
uniform float uDrift;
uniform float uPixelsPerMeter;
uniform vec2  uOrb;    // meters
uniform vec3  uRadii;  // from the orb's center, meters: a caught mote is gone, the orb's edge, the pull's reach
uniform vec2  uSizes;
uniform vec2  uLit;
uniform float uAlpha;
uniform vec3  uGlows[${MAX_GLOWS}]; // glowing waves: origin in meters, age in seconds (negative: none)
uniform vec4  uGlowLook; // rgb = color times peak opacity, w = seconds to fade
uniform vec4  uHitGlow;  // rgb = color times peak opacity, w = least size in px
uniform vec3  uGlowWave; // reach in meters, speed in meters per second, least size in px

float hash(float n) {
    return fract(sin(n) * 43758.5453);
}

void main() {
    float id = float(gl_VertexID % 8192);
    vec4 pick = vec4(hash(id + 0.1), hash(id + 0.3), hash(id + 0.5), hash(id + 0.7));

    // Motes drift less the closer the orb draws them, so they end up in it, and shrink once inside it.
    float toOrb = distance(aPosition, uOrb);
    float free = smoothstep(uRadii.y, uRadii.z, toOrb);
    float whole = smoothstep(uRadii.x, uRadii.y, toOrb);
    vec2 home = aPosition * uPixelsPerMeter;

    // Each half moves up to half the drift: the first with its neighbours, like slow air, the second on its own.
    vec2 air = sin(home.yx * vec2(0.021, 0.017) + uTime * vec2(0.23, 0.19));
    vec2 own = sin(uTime * (0.25 + 0.35 * pick.xy) + pick.zw * 6.2832);
    vec2 pos = home + (air + own) * 0.5 * uDrift * free;

    // The lightmap covers the screen, so the light on a mote is one read, and a mote in the dark costs no pixels.
    vec2 lightAt = (pos - uView.xy) * uView.z / uLightmapSize;
    vec3 light = textureLod(uLightmap, lightAt, 0.0).rgb;
    float brightness = max(light.r, max(light.g, light.b));
    bool onScreen = all(greaterThanEqual(lightAt, vec2(0.0))) && all(lessThanEqual(lightAt, vec2(1.0)));
    float lit = onScreen ? smoothstep(uLit.x, uLit.y, brightness) : 0.0;

    // A mote a glowing wave has passed shines by itself for a moment, in the dark too.
    float glow = 0.0;
    for (int i = 0; i < ${MAX_GLOWS}; i++) {
        float fromWave = distance(aPosition, uGlows[i].xy);
        float since = uGlows[i].z - fromWave / uGlowWave.y;
        if (uGlows[i].z < 0.0 || since < 0.0) continue;
        float left = max(1.0 - since / uGlowLook.w, 0.0);
        glow = max(glow, left * (1.0 - smoothstep(0.7, 1.0, fromWave / uGlowWave.x)));
    }

    float hit = uHitGlow.r + uHitGlow.g + uHitGlow.b > 0.0 ? aGlow.x : 0.0;

    if (lit <= 0.0 && glow <= 0.0 && hit <= 0.0) {
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        gl_PointSize = 1.0;
        vColor = vec4(0.0);
        return;
    }

    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(pos, 1.0)).xy, 0.0, 1.0);

    // Never under two pixels, or drifting motes would flicker. Smaller ones get fainter instead.
    float size = mix(uSizes.x, uSizes.y, pick.x * pick.x) * uView.z * whole;
    gl_PointSize = max(size, max(mix(2.0, uGlowWave.z, glow), mix(2.0, uHitGlow.w, hit)));
    float glint = 0.65 + 0.35 * sin(uTime * (0.5 + pick.y) + pick.w * 6.2832);
    float shown = glint * min(size * size / 4.0, 1.0);
    // The color of the light it floats in, paler.
    vColor = vec4(mix(light / max(brightness, 0.001), vec3(1.0), 0.35) * uAlpha * lit * shown + (uGlowLook.rgb * glow + uHitGlow.rgb * hit) * whole, 0.0);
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
 * out both the drift and the light it stands in. The homes are uploaded again only on frames when the orb or a wave moved some.
 */
export class MoteLayer {
    private readonly mesh: Mesh<Geometry, Shader>;
    private readonly homes: Buffer;
    private readonly hits: Buffer;
    private readonly hitGlow = new Float32Array([0, 0, 0, MotesConfig.waves.hitGlow.minSize]);
    private readonly bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    private hitGradient: LidarGradient | null = null;
    private readonly view = new Float32Array(4);
    private readonly lightmapSize = new Float32Array(2);
    private readonly orb = new Float32Array(2);
    private readonly radii = new Float32Array([MotesConfig.goneWithin, Config.Player.radius, MotesConfig.pullReach]);
    private readonly glows = new Float32Array(MAX_GLOWS * 3);
    private readonly moteUniforms: { uTime: number };
    private lightmap: Texture;

    constructor(private readonly field: MoteField, container: Container, lightmap: Texture) {
        this.lightmap = lightmap;
        this.homes = new Buffer({ data: field.positions, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
        this.hits = new Buffer({ data: field.glow, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
        const geometry = new Geometry({
            attributes: {
                aPosition: { buffer: this.homes, format: 'float32x2' },
                aGlow: { buffer: this.hits, format: 'unorm8x2' },
            },
            topology: 'point-list',
        });
        const { glow, stalkerDeath } = MotesConfig.waves;
        const [r, g, b] = new Color(glow.color).toArray();
        const moteUniforms = new UniformGroup({
            uView: { value: this.view, type: 'vec4<f32>' },
            uLightmapSize: { value: this.lightmapSize, type: 'vec2<f32>' },
            uTime: { value: 0, type: 'f32' },
            uDrift: { value: MotesConfig.drift, type: 'f32' },
            uPixelsPerMeter: { value: Config.PixelsPerMeter, type: 'f32' },
            uOrb: { value: this.orb, type: 'vec2<f32>' },
            uRadii: { value: this.radii, type: 'vec3<f32>' },
            uSizes: { value: new Float32Array([MotesConfig.minSize, MotesConfig.maxSize]), type: 'vec2<f32>' },
            uLit: { value: new Float32Array([MotesConfig.litFrom, MotesConfig.litFull]), type: 'vec2<f32>' },
            uAlpha: { value: MotesConfig.alpha, type: 'f32' },
            uGlows: { value: this.glows, type: 'vec3<f32>', size: MAX_GLOWS },
            uGlowLook: { value: new Float32Array([r * glow.alpha, g * glow.alpha, b * glow.alpha, glow.seconds]), type: 'vec4<f32>' },
            uHitGlow: { value: this.hitGlow, type: 'vec4<f32>' },
            uGlowWave: { value: new Float32Array([stalkerDeath.reach, stalkerDeath.speed, glow.minSize]), type: 'vec3<f32>' },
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

    /** Every frame, before `update`: the orb at (x, y) meters stirs the motes, and draws in those within `reach` (0: none). */
    collect(deltaTime: number, x: number, y: number, reach: number, corner: { x: number; y: number }, zoom: number): void {
        if (reach > 0) this.radii[2] = reach;
        this.orb[0] = x;
        this.orb[1] = y;
        const stirred = this.field.stir(deltaTime, x, y, reach, this.seen(corner, zoom));
        if (this.field.update(deltaTime, x, y, reach) || stirred) {
            this.homes.update();
            if (this.hitGradient) this.hits.update();
        }
        this.field.writeGlows(this.glows);
    }

    /** What the screen shows, in meters, with room for motes about to come into view. */
    private seen(corner: { x: number; y: number }, zoom: number): Readonly<QueryBounds> {
        const { bounds, lightmap } = this;
        const ppm = Config.PixelsPerMeter;
        const margin = MotesConfig.waves.viewMargin;
        bounds.minX = corner.x / ppm - margin;
        bounds.minY = corner.y / ppm - margin;
        bounds.maxX = (corner.x + lightmap.width / zoom) / ppm + margin;
        bounds.maxY = (corner.y + lightmap.height / zoom) / ppm + margin;
        return bounds;
    }

    /** The pulse's gradient, whose mid color lights the motes it hits; null: they stay unlit. */
    showGlow(gradient: LidarGradient | null): void {
        if (gradient === this.hitGradient) return;
        this.hitGradient = gradient;
        const { alpha } = MotesConfig.waves.hitGlow;
        const [r, g, b] = gradient ? new Color(gradient[1].color).toArray() : [0, 0, 0];
        this.hitGlow.set([r * alpha, g * alpha, b * alpha]);
        this.hits.update();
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
        this.hits.destroy();
    }
}
