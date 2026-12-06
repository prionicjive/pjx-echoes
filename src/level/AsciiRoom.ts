import type { LevelSkeleton } from './LevelSkeleton';
import type { Point } from '../utils/types';
import { TileKind, type TileMap } from '../utils/TileKind';

/**
 * Parses hand-crafted ASCII rows (see PracticeConfig for the legend) into a tile map and a LevelSkeleton.
 * Pure (no PIXI/physics), so rooms can be validated in tests. `exitColor` tints the single exit group.
 */
export function parseAsciiRoom(rows: readonly string[], exitColor: number): { map: TileMap; skeleton: LevelSkeleton } {
    const width = rows[0]?.length ?? 0;
    const map: TileMap = [];
    const skeleton: LevelSkeleton = {
        dimensions: { width, height: rows.length },
        playerSpawnPosition: { x: 0, y: 0 },
        exitGroups: [],
        torchPositions: [],
        antiPositions: [],
        sentryPositions: [],
        stalkerPositions: [],
    };
    let spawn: Point | null = null;
    let exit: Point | null = null;
    let switchPos: Point | null = null;
    const gates: Point[] = [];

    for (let y = 0; y < rows.length; y++) {
        const row = rows[y];
        if (row.length !== width) throw new Error(`Practice room row ${y} is ${row.length} wide, expected ${width}`);
        map.push([]);
        for (let x = 0; x < width; x++) {
            const point = { x, y };
            const ch = row[x];
            map[y].push(ch === '#' ? TileKind.Wall : TileKind.Open);
            switch (ch) {
                case '#': break; // walls live in `map` only
                case 'P': spawn = point; break;
                case 'T': skeleton.torchPositions.push(point); break;
                case 'A': skeleton.antiPositions.push(point); break;
                case 'S': skeleton.sentryPositions.push(point); break;
                case 'K': skeleton.stalkerPositions.push(point); break;
                case 'E': exit = point; break;
                case 's': switchPos = point; break;
                case 'G': gates.push(point); break;
                case '.': break;
                default: throw new Error(`Unknown practice tile '${ch}' at ${x},${y}`);
            }
        }
    }

    if (!spawn) throw new Error('Practice room has no player spawn (P)');
    skeleton.playerSpawnPosition = spawn;
    if (exit) {
        // A room with gates must have a switch to open them; an ungated exit needs neither
        if (gates.length > 0 && !switchPos) throw new Error('Practice room gates (G) need a switch (s)');
        skeleton.exitGroups.push({
            id: 0,
            exitPosition: exit,
            gatesPositions: gates,
            switchPosition: switchPos ?? undefined,
            color: exitColor,
        });
    }

    return { map, skeleton };
}
