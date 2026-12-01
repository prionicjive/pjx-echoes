// Blocky (tile-aligned, run-merged) wall edges. The game now builds rounded contours (CaveContourUtils);
// this older geometry survives only as a reference for tests and test helpers (docs/performance.md).
import * as planck from 'planck';
import type { Segment } from '../utils/types';

function createMergedHorizontalEdgesFromTilemap(tileMap: number[][], tileSize = 1) {
    const edgeSegments: Segment[] = [];

    const height = tileMap.length;
    const width = tileMap[0].length;

    for (let y = 0; y < height; y++) {
        let startX = null; // Tracks where a horizontal edge run begins

        for (let x = 0; x <= width; x++) {
            const wall = x < width && tileMap[y][x];          // current tile is a wall
            const isAboveOpen = y > 0 ? !tileMap[y - 1][x] : false; // tile above is open space

            // A horizontal edge exists between rows when one side is wall and the other is open.
            // We start a run when both are the same (wall==wall or open==open) meaning we just
            // crossed into an edge-boundary condition. We end when they differ again.
            //
            // Truth table for `wall == isAboveOpen` (start condition):
            //   wall=1, above=1 → both wall  → start (top face of a wall with wall above — interior edge)
            //   wall=0, above=0 → both open  → start (open tile with open above — no edge needed, but resets run)
            //   wall=1, above=0 → edge face   → end/emit
            //   wall=0, above=1 → edge face   → end/emit
            const shouldStart = (wall == isAboveOpen) && startX === null;
            const shouldEnd = (startX !== null && (wall != isAboveOpen)) || x === width;

            if (shouldStart) {
                startX = x;
            }

            if (shouldEnd && startX !== null) {
                edgeSegments.push({
                    a: new planck.Vec2(startX * tileSize, y * tileSize),
                    b: new planck.Vec2(x * tileSize, y * tileSize)
                });
                startX = null;
            }
        }
    }

    return edgeSegments;
}

function createMergedVerticalEdgesFromTilemap(tileMap: number[][], tileSize = 1) {
    const edgeSegments: Segment[] = [];

    const height = tileMap.length;
    const width = tileMap[0].length;

    for (let x = 0; x < width; x++) {
        let startY = null; // Tracks where a vertical edge run begins

        for (let y = 0; y <= height; y++) {
            const wall = y < height && tileMap[y][x];                   // current tile is a wall
            const isLeftOpen = x > 0 ? !tileMap[y]?.[x - 1] : false;  // tile to the left is open space

            // Same state-machine logic as horizontal, rotated 90°.
            // A vertical edge exists on the left face of a wall tile when the tile to its left is open.
            // `wall == isLeftOpen` means both sides match → boundary of a run; `wall != isLeftOpen` → emit.
            const shouldStart = (wall == isLeftOpen) && startY === null;
            const shouldEnd = (startY !== null && (wall != isLeftOpen)) || y === height;

            if (shouldStart) {
                startY = y;
            }

            if (shouldEnd && startY !== null) {
                edgeSegments.push({
                    a: new planck.Vec2(x * tileSize, startY * tileSize),
                    b: new planck.Vec2(x * tileSize, y * tileSize)
                });
                startY = null;
            }
        }
    }

    return edgeSegments;
}

export function createMergedEdgesFromTilemap(tileMap: number[][], tileSize = 1) {
    const horizontalEdges = createMergedHorizontalEdgesFromTilemap(tileMap, tileSize);
    const verticalEdges = createMergedVerticalEdgesFromTilemap(tileMap, tileSize);
    return [...horizontalEdges, ...verticalEdges];
}
