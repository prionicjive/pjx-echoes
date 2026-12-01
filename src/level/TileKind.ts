// Pure tile vocabulary of a cave grid (`map[y][x]`). Every wall/open decision in generation, contour tracing,
// ASCII parsing and the test helpers goes through `isSolid`, so new tile kinds (special surfaces) only need a
// value here and a decision in `isSolid`, not a hunt for scattered `=== 1` checks.

export const TileKind = {
    Open: 0,
    Wall: 1,
} as const;
export type TileKind = typeof TileKind[keyof typeof TileKind];

/** Row-major tile grid: `map[y][x]`. */
export type TileMap = TileKind[][];

/** True when the tile blocks movement, light and LIDAR (it becomes part of the contour walls). */
export function isSolid(tile: TileKind): boolean {
    return tile === TileKind.Wall;
}
