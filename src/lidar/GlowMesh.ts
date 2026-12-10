import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader } from 'pixi.js';
import { appendGlowQuads, GlowQuadBuffer, quadIndices } from './GlowQuads.ts';
import type { GlowPoint } from './LidarScan.ts';

const VERTEX = /* glsl */ `
in vec2 aPosition;
in vec4 aColor;
out vec4 vColor;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform vec4 uWorldColorAlpha;
uniform mat3 uTransformMatrix;
uniform vec4 uColor;

void main() {
    mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
    gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
    // Premultiplied, like a Graphics stroke (the mesh is drawn with the additive blend)
    vColor = vec4(aColor.rgb * aColor.a, aColor.a) * uColor * uWorldColorAlpha;
}
`;

const FRAGMENT = /* glsl */ `
in vec4 vColor;
out vec4 finalColor;

void main() {
    finalColor = vColor;
}
`;

/**
 * The retained LIDAR wall glow as ONE append-only mesh (#152, PERF-2; audit option A): every revealed chord is a
 * 2 px quad in a growing vertex buffer, drawn in a single `no-batch` draw call with its own tiny shader, so the
 * draw cost no longer climbs with the number of strokes the way ~8,800 retained `Graphics` strokes did.
 * New quads re-upload the used part of the buffers on the frame they arrive (pulse frames only); idle frames upload
 * nothing. Same look as the stroke path: same quads, colours and alphas, additive (pixel-compared in the PR).
 */
export class GlowMesh {
    readonly mesh: Mesh<Geometry, Shader>;
    private readonly quads = new GlowQuadBuffer();
    private indices = quadIndices(new Uint32Array(0), 1024);
    private readonly positionBuffer: Buffer;
    private readonly colorBuffer: Buffer;
    private readonly indexBuffer: Buffer;
    private dirty = false;

    constructor() {
        this.positionBuffer = new Buffer({ data: new Float32Array(0), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
        this.colorBuffer = new Buffer({ data: new Uint8Array(0), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
        this.indexBuffer = new Buffer({ data: new Uint32Array(0), usage: BufferUsage.INDEX | BufferUsage.COPY_DST });
        const geometry = new Geometry({
            attributes: {
                aPosition: { buffer: this.positionBuffer, format: 'float32x2' },
                aColor: { buffer: this.colorBuffer, format: 'unorm8x4' },
            },
            indexBuffer: this.indexBuffer,
        });
        const shader = new Shader({
            glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'lidar-glow-mesh' }),
            resources: {},
        });
        this.mesh = new Mesh({ geometry, shader });
        this.mesh.blendMode = 'add';
        this.mesh.visible = false; // Nothing to draw until the first glow
    }

    /** Chords (sub-segments) held. */
    get segments(): number {
        return this.quads.quads;
    }

    /** Appends one glow (see `appendGlowQuads`); uploaded in `flush()`. */
    add(points: readonly GlowPoint[], ppm: number, thicknessPx: number, alpha: number): void {
        if (appendGlowQuads(this.quads, points, ppm, thicknessPx, alpha) > 0) this.dirty = true;
    }

    /** Once per frame before rendering: hands the used part of the buffers to PIXI if anything was added. */
    flush(): void {
        if (!this.dirty) return;
        this.dirty = false;
        const n = this.quads.quads;
        this.indices = quadIndices(this.indices, n);
        this.positionBuffer.data = this.quads.positions.subarray(0, n * 8);
        this.colorBuffer.data = this.quads.colors.subarray(0, n * 16);
        this.indexBuffer.data = this.indices.subarray(0, n * 6);
        this.mesh.visible = n > 0;
    }

    /** Level teardown: keeps the GPU objects and the grown arrays, draws nothing until new glows arrive. */
    clear(): void {
        this.quads.reset();
        this.dirty = false;
        this.positionBuffer.data = new Float32Array(0);
        this.colorBuffer.data = new Uint8Array(0);
        this.indexBuffer.data = new Uint32Array(0);
        this.mesh.visible = false;
    }

    destroy(): void {
        this.mesh.destroy({ children: true });
        this.positionBuffer.destroy();
        this.colorBuffer.destroy();
        this.indexBuffer.destroy();
    }
}
