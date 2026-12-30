// Pure (no PIXI / Planck / DOM): where a cave's persistent motes live. Its own seeded generator, so turning motes on
// never changes a cave's other draws.
import { MotesConfig } from '../config/MotesConfig';
import { RandomGenerator } from '../utils/RandomGenerator';
import type { SpatialGrid } from '../utils/SpatialGrid';
import type { Segment } from '../utils/types';
import { isSolid, type TileMap } from '../utils/TileKind';

/** Tries per mote before giving up on its tile (narrow tiles have little room away from the rock). */
const TRIES = 4;

/** Mote homes as `[x, y, x, y, ...]` in meters: evenly over the open tiles, `wallClearance` away from every wall. */
export function scatterMotes(map: TileMap, walls: SpatialGrid, seed: string): Float32Array {
    const { perOpenTile, wallClearance } = MotesConfig;
    const rng = new RandomGenerator(`${seed}/motes`);
    const homes: number[] = [];
    map.forEach((row, tileY) => row.forEach((tile, tileX) => {
        if (isSolid(tile)) return;
        for (let i = 0; i < perOpenTile; i++) {
            for (let t = 0; t < TRIES; t++) {
                const x = tileX + rng.random();
                const y = tileY + rng.random();
                if (!hasClearance(walls, x, y, wallClearance)) continue;
                homes.push(x, y);
                break;
            }
        }
    }));
    return new Float32Array(homes);
}

/** Reused by every query, which returns how many of its entries count. */
const nearby: Segment[] = [];

function hasClearance(walls: SpatialGrid, x: number, y: number, clearance: number): boolean {
    const count = walls.query({ minX: x - clearance, maxX: x + clearance, minY: y - clearance, maxY: y + clearance }, nearby);
    for (let i = 0; i < count; i++) {
        const { a, b } = nearby[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const along = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1);
        const t = Math.min(1, Math.max(0, along));
        if (Math.hypot(x - a.x - dx * t, y - a.y - dy * t) < clearance) return false;
    }
    return true;
}
