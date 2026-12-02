// Pure tile vocabulary of a cave grid (`map[y][x]`). Every wall/open *check* in generation, contour tracing,
// ASCII parsing and the test helpers goes through `isSolid`, so a new tile kind (special surfaces) is classified
// in one place. Map gen still writes plain Wall/Open (smoothing, tunnels, connectivity rewrite tiles), so a new
// kind must be stamped after map gen or those passes taught to keep it.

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
