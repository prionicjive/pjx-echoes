import { Point } from "../utils/types";
import { ExitGroup } from "./ExitGroup";
import type { ScatteredPositions } from "./ScatteredEntities";

/** Where everything in a cave goes. The scattered lists (`torchPositions`, ...) come from `SCATTERED_ENTITIES`. */
export interface LevelSkeleton extends ScatteredPositions {
    dimensions: { width: number; height: number };
    playerSpawnPosition: Point;
    exitGroups: ExitGroup[];
}
