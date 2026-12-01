import { Point } from "../utils/types";
import { RandomGenerator } from './RandomGenerator';
import { TileKind, isSolid, type TileMap } from '../level/TileKind';

// MapUtils.ts
/**
 * Utilities for procedural map/maze generation: Drunkard's Walk with cellular-automata smoothing, plus flood-fill connectivity.
 * Produces a random but playable map for each game session.
 *
 * @module MapUtils
 */

/**
 * Represents the result of a map generation operation.
 * @typedef {Object} MapData
 * @property {TileMap} map - The generated map (`TileKind` per tile; see `isSolid`)
 * @property {string[]} openSpaces - Array of open tile positions as "x,y" strings
 */
interface MapData {
    map: TileMap, openSpaces: string[]
}

/**
 * MapUtils provides static methods for generating and rendering procedural maps.
 */
export class MapUtils {
    /**
     * Generates a map with many small caves using Drunkard's Walk, then smooths it with cellular automata.
     * @param {number} mapWidth
     * @param {number} mapHeight
     * @param {number} percentOpen
     * @param {number} maxWalkers
     * @param {number} walkerLifetime - How many steps each walker takes before respawn.
     * @param {number} smoothingSteps - How many smoothing passes to run.
     * @param {RandomGenerator} rng - Seeded generator (all randomness flows through it)
     * @returns {MapData}
     */
    static generateFromDrunkardsWalkWithSmoothing(
        mapWidth: number,
        mapHeight: number,
        percentOpen: number,
        maxWalkers: number,
        walkerLifetime: number,
        smoothingSteps: number,
        rng: RandomGenerator
    ): MapData {
        // 1. Drunkard's Walk with many small caves
        const map: TileMap = Array.from({ length: mapHeight }, () => Array<TileKind>(mapWidth).fill(TileKind.Wall));
        const totalTiles = mapWidth * mapHeight;
        const targetOpen = Math.floor(totalTiles * percentOpen);

        let openCount = 0;
        let walkers: { x: number, y: number, steps: number }[] = [];
        for (let i = 0; i < maxWalkers; i++) {
            walkers.push({
                x: rng.nextInt(mapWidth - 2) + 1,
                y: rng.nextInt(mapHeight - 2) + 1,
                steps: 0
            });
        }

        while (openCount < targetOpen) {
            for (let w = 0; w < walkers.length; w++) {
                const walker = walkers[w];
                if (isSolid(map[walker.y][walker.x])) {
                    map[walker.y][walker.x] = TileKind.Open;
                    openCount++;
                }
                walker.steps++;
                const dirs = [
                    [0, -1], [0, 1], [-1, 0], [1, 0]
                ];
                const [dx, dy] = dirs[rng.nextInt(dirs.length)];
                let nx = Math.max(1, Math.min(mapWidth - 2, walker.x + dx));
                let ny = Math.max(1, Math.min(mapHeight - 2, walker.y + dy));
                walker.x = nx;
                walker.y = ny;

                if (walker.steps >= walkerLifetime) {
                    // Respawn at a random wall tile
                    let found = false;
                    for (let tries = 0; tries < 100 && !found; tries++) {
                        const rx = rng.nextInt(mapWidth - 2) + 1;
                        const ry = rng.nextInt(mapHeight - 2) + 1;
                        if (isSolid(map[ry][rx])) {
                            walker.x = rx;
                            walker.y = ry;
                            walker.steps = 0;
                            found = true;
                        }
                    }
                    if (!found) walker.steps = 0;
                }
            }
        }

        // 2. Smoothing with cellular automata
        function countWallNeighbors(x: number, y: number) {
            let count = 0;
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    if (dx === 0 && dy === 0) continue;
                    const nx = x + dx, ny = y + dy;
                    if (ny < 0 || ny >= mapHeight || nx < 0 || nx >= mapWidth) {
                        count++; // Out-of-bounds is wall
                    } else if (isSolid(map[ny][nx])) {
                        count++;
                    }
                }
            }
            return count;
        }

        for (let step = 0; step < smoothingSteps; step++) {
            const newMap = map.map(arr => arr.slice());
            for (let y = 0; y < mapHeight; y++) {
                for (let x = 0; x < mapWidth; x++) {
                    const wallNeighbors = countWallNeighbors(x, y);
                    if (wallNeighbors >= 5) {
                        newMap[y][x] = TileKind.Wall;
                    } else {
                        newMap[y][x] = TileKind.Open;
                    }
                }
            }
            for (let y = 0; y < mapHeight; y++) {
                for (let x = 0; x < mapWidth; x++) {
                    map[y][x] = newMap[y][x];
                }
            }
        }

        // 3. Connect caves with tunnels
        MapUtils.connectCavesWithTunnels(map, mapWidth, mapHeight);

        // 4. Ensure connectivity and find open spaces
        return MapUtils.ensureConnectivity(map, mapWidth, mapHeight);
    }

    /**
         * Ensures all open spaces are reachable (single connected component).
         * Uses a flood fill from the center (or nearest open tile) to find reachable spaces.
         * Any unreachable open space is converted to a wall.
         */
    static ensureConnectivity(map: TileMap, mapWidth: number, mapHeight: number): MapData {
        const visited = new Set<string>();
        let startX: number = Math.floor(mapWidth / 2);
        let startY: number = Math.floor(mapHeight / 2);

        // If the center is a wall, find the first open space
        if (isSolid(map[startY][startX])) {
            outer: for (let y = 0; y < mapHeight; y++) {
                for (let x = 0; x < mapWidth; x++) {
                    if (!isSolid(map[y][x])) {
                        startX = x;
                        startY = y;
                        break outer;
                    }
                }
            }
        }

        // Flood fill from the starting open space
        const queue: Point[] = [{x: startX, y: startY}];
        while (queue.length > 0) {
            const entry = queue.pop();

            if (entry) {
                const key = `${entry.x},${entry.y}`;

                if (visited.has(key)) continue;
                visited.add(key);

                // Check all four cardinal directions
                for (const [dx, dy] of [[1,0], [-1,0], [0,1], [0,-1]]) {
                    const nx = entry.x + dx;
                    const ny = entry.y + dy;
                    if (nx >= 0 && ny >= 0 && nx < mapWidth && ny < mapHeight) {
                        if (!isSolid(map[ny][nx])) {
                            queue.push({x: nx, y: ny});
                        }
                    }
                }
            }
        }

        // Mark any unreachable open spaces as walls
        for (let y = 0; y < mapHeight; y++) {
            for (let x = 0; x < mapWidth; x++) {
                const key = `${x},${y}`;
                if (!isSolid(map[y][x]) && !visited.has(key)) {
                    map[y][x] = TileKind.Wall; // Wall it off
                }
            }
        }

        return {
            map,
            openSpaces: Array.from(visited)
        };
    }

    /**
     * Connects all disconnected caves in the map with tunnels at least tunnelWidth wide.
     * Modifies the map in-place.
     */
    static connectCavesWithTunnels(
        map: TileMap,
        mapWidth: number,
        mapHeight: number,
        tunnelWidth: number = 2
    ): void {
        // 1. Find all regions (each region is an array of {x, y})
        const regions: { x: number, y: number }[][] = [];
        const visited = Array.from({ length: mapHeight }, () => Array(mapWidth).fill(false));
        function floodFill(sx: number, sy: number, region: { x: number, y: number }[]) {
            const stack = [{ x: sx, y: sy }];
            while (stack.length) {
                const { x, y } = stack.pop()!;
                if (
                    x < 0 || x >= mapWidth || y < 0 || y >= mapHeight ||
                    visited[y][x] || isSolid(map[y][x])
                ) continue;
                visited[y][x] = true;
                region.push({ x, y });
                stack.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y + 1 }, { x, y: y - 1 });
            }
        }
        for (let y = 0; y < mapHeight; y++) {
            for (let x = 0; x < mapWidth; x++) {
                if (!visited[y][x] && !isSolid(map[y][x])) {
                    const region: { x: number, y: number }[] = [];
                    floodFill(x, y, region);
                    if (region.length > 0) regions.push(region);
                }
            }
        }
        if (regions.length <= 1) return; // Already connected

        // 2. Sort regions by size (largest first)
        regions.sort((a, b) => b.length - a.length);
        const mainRegion = regions[0];

        // 3. For each other region, connect to main region
        for (let i = 1; i < regions.length; i++) {
            // Find closest pair of points between this region and mainRegion
            let minDist = Infinity, bestA = null, bestB = null;
            for (const a of regions[i]) {
                for (const b of mainRegion) {
                    const dist = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
                    if (dist < minDist) {
                        minDist = dist;
                        bestA = a;
                        bestB = b;
                    }
                }
            }
            // Dig a tunnel from bestA to bestB (Bresenham, but carve a square at each step)
            if (bestA && bestB) {
                let { x: x0, y: y0 } = bestA;
                const { x: x1, y: y1 } = bestB;
                while (x0 !== x1 || y0 !== y1) {
                    // Carve a tunnelWidth x tunnelWidth square
                    for (let dy = -Math.floor(tunnelWidth / 2); dy <= Math.floor(tunnelWidth / 2); dy++) {
                        for (let dx = -Math.floor(tunnelWidth / 2); dx <= Math.floor(tunnelWidth / 2); dx++) {
                            const nx = x0 + dx, ny = y0 + dy;
                            if (nx >= 0 && nx < mapWidth && ny >= 0 && ny < mapHeight) {
                                map[ny][nx] = TileKind.Open;
                            }
                        }
                    }
                    // Step towards target
                    if (x0 !== x1) x0 += Math.sign(x1 - x0);
                    else if (y0 !== y1) y0 += Math.sign(y1 - y0);
                }
            }
            // After connecting, add this region's points to mainRegion for further connections
            mainRegion.push(...regions[i]);
        }
    }
}
