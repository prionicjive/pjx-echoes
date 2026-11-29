import { ProcGenLevelType } from "../level/types";

export interface ProcGenLevelOptions {
    Dimensions: {
        width: number;
        height: number;
    };
    minDistanceBetweenPlayerSpawnAndExit: number;
    minDistanceBetweenSwitchAndExit: number;
    minDistanceBetweenExits: number;
    radiusAroundExitForGates: number;
    numExits: number;
    /** How many random candidates to try before falling back to unconstrained exit placement. */
    exitPlacementRetries: number;
    /** How many random candidates to try before falling back to unconstrained switch placement. */
    switchPlacementRetries: number;
    torchChance: number;
    antiChance: number;
    sentryChance: number;
    /** Exact entity counts. When set they replace the matching `*Chance` (used by depth scaling). */
    torchCount?: number;
    antiCount?: number;
    sentryCount?: number;
    seed?: string | number; // Optional seed for deterministic generation
    MapGeneration: {
        type: MapGenerationType;
        Options: CellularAutomataOptions | DrunkardsWalkWithSmoothingOptions;
    };
}

export type MapGenerationType = 'CellularAutomata' | 'DrunkardsWalkWithSmoothing';

export interface CellularAutomataOptions {
    wallChance: number;
    smoothingSteps: number;
}

export interface DrunkardsWalkWithSmoothingOptions {
    percentOpen: number;
    maxWalkers: number;
    walkerLifetime: number;
    smoothingSteps: number;
}

export const ProcGenLevelsConfig: Record<ProcGenLevelType, ProcGenLevelOptions> = {
    Standard: {
        //seed: "n5n034mzvk96m77bz8bst3",
        Dimensions: {
            width: 96,       // Width of the generated level (in grid units)
            height: 96
        },
        minDistanceBetweenPlayerSpawnAndExit: 48,
        minDistanceBetweenSwitchAndExit: 32,
        minDistanceBetweenExits: 36,
        radiusAroundExitForGates: 3,
        numExits: 3,
        exitPlacementRetries: 10,
        switchPlacementRetries: 20,
        torchChance: 0.00087,
        antiChance: 0.00065,
        sentryChance: 0.0052,
        MapGeneration: {   
            type: 'DrunkardsWalkWithSmoothing',
            Options: {
                percentOpen: 0.55, // Try 0.10–0.18 for lots of small caves
                maxWalkers: 18, // Try 10-20 walkers
                walkerLifetime: 70, // Try 30-80
                smoothingSteps: 2 // Try 1-3
            }
        } 
    },
    Simple: { 
        //seed: "h43pe25ithdf1mkwzbvj",    
        Dimensions: {
            width: 42,       // Width of the generated level (in grid units)
            height: 42
        },
        minDistanceBetweenPlayerSpawnAndExit: 21,
        minDistanceBetweenSwitchAndExit: 12,
        minDistanceBetweenExits: 10,
        radiusAroundExitForGates: 2,
        numExits: 2,
        exitPlacementRetries: 10,
        switchPlacementRetries: 20,
        torchChance: 0.00087,
        antiChance: 0.00065,
        sentryChance: 0.0095,
        MapGeneration: {   
            type: 'CellularAutomata',
            Options: {
                wallChance: 0.45, // Chance that any given space is a wall
                smoothingSteps: 4 // How many times to smooth the map
            }
        } 
    }
};

// ---------------------------------------------------------------------------
// Depth scaling (see utils/DepthScaling.ts)
// ---------------------------------------------------------------------------
// Procedural caves are derived from the depth (levelsCompleted + 1). Depths before `fullSizeDepth`
// interpolate linearly between the keyframes below (integers are rounded, cave size is rounded to an
// even number); `fullSizeDepth` and every deeper depth is exactly the `Standard` preset plus the
// `fullSize` entity counts, so deep runs never grow past the caps. Spawn/exit/switch distances are not
// listed here: they keep Standard's ratios to the cave size.

/** Per-depth knobs that scale. `size` is the width and height of the (square) cave in tiles. */
export interface DepthTuning {
    size: number;
    percentOpen: number;
    maxWalkers: number;
    /** Exit + switch + gate groups */
    numExits: number;
    radiusAroundExitForGates: number;
    torches: number;
    antis: number;
    sentries: number;
    /** Sentries needed for the map reveal (clamped to those that spawned) */
    sentryTarget: number;
}

export interface DepthKeyframe extends DepthTuning {
    depth: number;
}

export const DepthScalingConfig = {
    /** Depth at which (and beyond which) caves are full size. */
    fullSizeDepth: 6,

    /** Early keyframes, ascending by depth and all below `fullSizeDepth`. */
    ramp: [
        { depth: 1, size: 48, percentOpen: 0.60, maxWalkers: 8,  numExits: 1, radiusAroundExitForGates: 2, torches: 3, antis: 1, sentries: 7,  sentryTarget: 3 },
        { depth: 3, size: 64, percentOpen: 0.58, maxWalkers: 12, numExits: 2, radiusAroundExitForGates: 2, torches: 4, antis: 2, sentries: 12, sentryTarget: 4 },
    ] as readonly DepthKeyframe[],

    /** Entity counts at full size (the rest of the full-size cave comes from `Standard`). */
    fullSize: { torches: 5, antis: 4, sentries: 20, sentryTarget: 7 },

    /**
     * Tablet safety cap on light-emitting entities per cave: player + (exit + switch) per group +
     * torches + antis + sentries. Sentries (dynamic lights) are trimmed first if a tuning edit exceeds it.
     */
    maxTotalLights: 40,
} as const;
