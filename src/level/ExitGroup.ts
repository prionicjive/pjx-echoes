import { Point } from "../utils/types";

export interface ExitGroup {
    id: number;
    exitPosition: Point;
    gatesPositions: Point[];
    /** Omitted for an ungated exit (e.g. practice Room 1): no switch entity is created. */
    switchPosition?: Point;
    color: number; // Hex color value
}