import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { buildWallRegions } from './WallRegions';

/**
 * Static vector rendering of the rounded cave walls: one Graphics holding the solid rock fill (padded
 * map rect and rock islands, with floor loops cut out) plus an optional rim along the true line/arc pieces.
 * Built once per level, never touched per frame. Sits above the lightmap so the fill clips light exactly
 * at the physics contour. Owns its GPU geometry: call destroy() when the level goes away.
 */
export class CaveWallRenderer {
    private graphics: PIXI.Graphics | null;
    private rim: PIXI.Graphics | null;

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

        // Rim lives in its own Graphics so debug key 2 can toggle it without rebuilding anything
        const rim = new PIXI.Graphics();
        let hasRim = false;
        {
            for (const loop of contours.loops) {
                const first = loop.pieces[0];
                if (!first) continue;
                rim.moveTo(first.a.x * ppm, first.a.y * ppm);
                for (const p of loop.pieces) {
                    if (p.kind === 'line') rim.lineTo(p.b.x * ppm, p.b.y * ppm);
                    else rim.arc(p.center.x * ppm, p.center.y * ppm, p.radius * ppm, p.startAngle, p.endAngle, p.endAngle < p.startAngle);
                }
                rim.closePath();
                hasRim = true;
            }
            if (hasRim) rim.stroke({ width: cfg.rimWidthPx, color: cfg.rimColor, alpha: cfg.rimAlpha });
        }

        rim.visible = Config.Debug.showWallRim;

        container.addChild(g, rim);
        this.graphics = g;
        this.rim = rim;
    }

    setRimVisible(visible: boolean) {
        if (this.rim) this.rim.visible = visible;
    }

    destroy() {
        // Destroying removes each from its parent and frees GPU geometry
        this.graphics?.destroy();
        this.rim?.destroy();
        this.graphics = null;
        this.rim = null;
    }
}
