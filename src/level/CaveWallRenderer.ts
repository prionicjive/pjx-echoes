import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { buildWallRegions } from './WallRegions';

/**
 * Static vector rendering of the rounded cave walls: one Graphics holding the solid rock fill (padded
 * map rect and rock islands, with floor loops cut out) plus a rim along the true line/arc pieces, built lazily the first time it is shown.
 * Built once per level, never touched per frame. Sits above the lightmap so the fill clips light exactly
 * at the physics contour. Owns its GPU geometry: call destroy() when the level goes away.
 */
export class CaveWallRenderer {
    private graphics: PIXI.Graphics | null;
    private rim: PIXI.Graphics | null = null;
    private readonly contours: ContourGeometry;
    private readonly container: PIXI.Container;

    constructor(contours: ContourGeometry, dimensions: { width: number; height: number }, container: PIXI.Container) {
        const ppm = Config.PixelsPerMeter;
        const cfg = Config.WallRender;
        const g = new PIXI.Graphics();
        const px = (pts: { x: number; y: number }[]) => pts.flatMap(p => [p.x * ppm, p.y * ppm]);

        const regions = buildWallRegions(
            contours.loops.map(l => l.vertices),
            { minX: 0, minY: 0, maxX: dimensions.width, maxY: dimensions.height },
            cfg.outerMargin
        );
        for (const region of regions) {
            g.poly(px(region.outer)).fill({ color: cfg.fillColor });
            for (const hole of region.holes) g.poly(px(hole)).cut();
        }

        container.addChild(g);
        this.graphics = g;
        this.contours = contours;
        this.container = container;
    }

    /** Shows/hides the rim. Its geometry is built on the first show (it is a debug view, so most levels never pay for it). */
    setRimVisible(visible: boolean) {
        if (visible && !this.rim) this.rim = this.buildRim();
        if (this.rim) this.rim.visible = visible;
    }

    private buildRim(): PIXI.Graphics | null {
        if (!this.graphics) return null; // already destroyed
        const ppm = Config.PixelsPerMeter;
        const cfg = Config.WallRender;
        const rim = new PIXI.Graphics();
        let hasPath = false;
        for (const loop of this.contours.loops) {
            const first = loop.pieces[0];
            if (!first) continue;
            rim.moveTo(first.a.x * ppm, first.a.y * ppm);
            for (const p of loop.pieces) {
                if (p.kind === 'line') rim.lineTo(p.b.x * ppm, p.b.y * ppm);
                else rim.arc(p.center.x * ppm, p.center.y * ppm, p.radius * ppm, p.startAngle, p.endAngle, p.endAngle < p.startAngle);
            }
            rim.closePath();
            hasPath = true;
        }
        if (hasPath) rim.stroke({ width: cfg.rimWidthPx, color: cfg.rimColor, alpha: cfg.rimAlpha });
        this.container.addChild(rim);
        return rim;
    }

    destroy() {
        // Destroying removes each from its parent and frees GPU geometry
        this.graphics?.destroy();
        this.rim?.destroy();
        this.graphics = null;
        this.rim = null;
    }
}
