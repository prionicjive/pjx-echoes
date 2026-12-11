import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { buildWallRegions } from './WallRegions';
import { traceContourLoops } from './ContourPath';
import { chunkInView, chunkWallTriangles, wallChunkGrid, type WallChunk } from './WallChunks';

/**
 * Static rendering of the rounded cave walls: the solid rock fill (padded map rect and rock islands, with floor loops
 * cut out), triangulated once and split into a grid of chunk meshes that `cull()` hides off screen (PERF-5, #151),
 * plus a rim along the true line/arc pieces, built lazily the first time it is shown. Built once per level; per frame
 * only the chunks' `renderable` changes, and only when one crosses the view edge. Sits above the lightmap so the fill
 * clips light exactly at the physics contour. Owns its GPU geometry: call destroy() when the level goes away.
 */
export class CaveWallRenderer {
    private chunks: { mesh: PIXI.Mesh<PIXI.MeshGeometry, PIXI.Shader>; box: WallChunk }[] = [];
    private destroyed = false;
    private rim: PIXI.Graphics | null = null;
    private readonly contours: ContourGeometry;
    private readonly container: PIXI.Container;

    constructor(contours: ContourGeometry, dimensions: { width: number; height: number }, container: PIXI.Container) {
        const ppm = Config.PixelsPerMeter;
        const cfg = Config.WallRender;
        const regions = buildWallRegions(
            contours.loops.map(l => l.vertices),
            { minX: 0, minY: 0, maxX: dimensions.width, maxY: dimensions.height },
            cfg.outerMargin
        );

        // Each region (outer ring + holes) through earcut, the triangulator PIXI's own poly fill + cut uses
        const vertices: number[] = [];
        const indices: number[] = [];
        for (const region of regions) {
            const flat: number[] = [];
            const holeStarts: number[] = [];
            for (const p of region.outer) flat.push(p.x * ppm, p.y * ppm);
            for (const hole of region.holes) {
                holeStarts.push(flat.length / 2);
                for (const p of hole) flat.push(p.x * ppm, p.y * ppm);
            }
            const base = vertices.length / 2;
            for (const i of PIXI.earcut(flat, holeStarts, 2)) indices.push(base + i);
            for (const v of flat) vertices.push(v);
        }

        const grid = wallChunkGrid(0, 0, dimensions.width * ppm, dimensions.height * ppm, cfg.chunkSizePx);
        for (const box of chunkWallTriangles(vertices, indices, grid)) {
            const mesh = new PIXI.Mesh({
                geometry: new PIXI.MeshGeometry({
                    positions: box.positions,
                    uvs: new Float32Array(box.positions.length),
                    indices: box.indices,
                    shrinkBuffersToFit: true,
                }),
                texture: PIXI.Texture.WHITE,
            });
            // Static and large: its own draw call, moved by the camera through a uniform, never re-packed into a batch
            mesh.geometry.batchMode = 'no-batch';
            mesh.tint = cfg.fillColor;
            container.addChild(mesh);
            this.chunks.push({ mesh, box });
        }

        this.contours = contours;
        this.container = container;
    }

    /**
     * Hides the chunks outside the camera view (world px, grown by `Config.WallRender.cullMarginPx`). Returns how many
     * are hidden. Changing `renderable` rebuilds the walls' draw list, which happens only as chunks cross the edge.
     */
    cull(viewX: number, viewY: number, viewWidth: number, viewHeight: number): number {
        const margin = Config.WallRender.cullMarginPx;
        let hidden = 0;
        for (const { mesh, box } of this.chunks) {
            const show = chunkInView(box, viewX, viewY, viewWidth, viewHeight, margin);
            if (mesh.renderable !== show) mesh.renderable = show;
            if (!show) hidden++;
        }
        return hidden;
    }

    /** Wall chunk meshes (`?debug`). */
    get chunkCount(): number {
        return this.chunks.length;
    }

    /** Shows/hides the rim. Its geometry is built on the first show (it is a debug view, so most levels never pay for it). */
    setRimVisible(visible: boolean) {
        if (visible && !this.rim) this.rim = this.buildRim();
        if (this.rim) this.rim.visible = visible;
    }

    private buildRim(): PIXI.Graphics | null {
        if (this.destroyed) return null;
        const ppm = Config.PixelsPerMeter;
        const cfg = Config.WallRender;
        const rim = new PIXI.Graphics();
        if (traceContourLoops(rim, this.contours.loops, ppm)) rim.stroke({ width: cfg.rimWidthPx, color: cfg.rimColor, alpha: cfg.rimAlpha });
        this.container.addChild(rim);
        return rim;
    }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        // Destroying removes each from its parent; Mesh.destroy() leaves its geometry, so free that too
        for (const { mesh } of this.chunks) {
            const geometry = mesh.geometry;
            mesh.destroy();
            geometry.destroy();
        }
        this.chunks = [];
        this.rim?.destroy();
        this.rim = null;
    }
}
