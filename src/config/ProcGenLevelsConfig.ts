import { ProcGenLevelType } from "../level/types";

export interface ProcGenLevelOptions {
    Dimensions: {
        width: number;
        height: number;
    };
    minDistanceBetweenPlayerSpawnAndExit: number;
    minDistanceBetweenSwitchAndExit: number;
    minDistanceBetweenExits: number;
    /** Stalkers never spawn closer than this (straight line) to the player spawn. */
    minDistanceBetweenPlayerSpawnAndStalker: number;
    radiusAroundExitForGates: number;
    numExits: number;
    /** How many random candidates to try before falling back to unconstrained exit placement. */
    exitPlacementRetries: number;
    /** How many random candidates to try before falling back to unconstrained switch placement. */
    switchPlacementRetries: number;
    torchChance: number;
    sentryChance: number;
    /** Exact entity counts. When set they replace the matching `*Chance` (used by depth scaling). */
    torchCount?: number;
    sentryCount?: number;
    /** Stalkers placed (absent = none; they have no `*Chance`). */
    stalkerCount?: number;
    seed?: string | number; // Optional seed for deterministic generation
    MapGeneration: {
        type: 'DrunkardsWalkWithSmoothing';
        Options: DrunkardsWalkWithSmoothingOptions;
    };
}

interface DrunkardsWalkWithSmoothingOptions {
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
        minDistanceBetweenPlayerSpawnAndStalker: 24,
        radiusAroundExitForGates: 3,
        numExits: 3,
        exitPlacementRetries: 10,
        switchPlacementRetries: 20,
        torchChance: 0.00087,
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
    }
};

// ---------------------------------------------------------------------------
// Depth scaling (see utils/DepthScaling.ts)
// ---------------------------------------------------------------------------
// Procedural caves are derived from the depth (levelsCompleted + 1). Depths before `fullSizeDepth`
// interpolate linearly between the keyframes below (integers are rounded, cave size is rounded to an
// even number); `fullSizeDepth` and every deeper depth is the `Standard` preset plus the `fullSize` entity
// counts, so deep runs never grow past the caps; only the Stalker count keeps rising (`beyondFullSize`). Spawn/exit/switch distances are not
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
    sentries: number;
    /** Stalkers (no light, so outside the light budget) */
    stalkers: number;
}

export interface DepthKeyframe extends DepthTuning {
    depth: number;
}

export const DepthScalingConfig = {
    /** Depth at which (and beyond which) caves are full size. */
    fullSizeDepth: 6,

    /**
     * Early keyframes, ascending by depth and all below `fullSizeDepth`. The map reveal needs every Sentry in the cave
     * (#136), so `sentries` is also the reveal target: provisional counts (5 / 6 / 9; Depth 1 raised from 4 after the owner play-test, 2026-12-11).
     */
    ramp: [
        { depth: 1, size: 48, percentOpen: 0.60, maxWalkers: 8,  numExits: 1, radiusAroundExitForGates: 2, torches: 3, sentries: 5, stalkers: 0 },
        { depth: 3, size: 64, percentOpen: 0.58, maxWalkers: 12, numExits: 2, radiusAroundExitForGates: 2, torches: 4, sentries: 6, stalkers: 2 },
    ] satisfies readonly DepthKeyframe[] as readonly DepthKeyframe[],

    /** Entity counts at full size (the rest of the full-size cave comes from `Standard`). */
    fullSize: { torches: 5, sentries: 9, stalkers: 4 },

    /**
     * Past full size the cave stops growing (size and light caps), but the hunt keeps climbing: one more Stalker every
     * `extraStalkerEveryDepths` depths, up to `maxStalkers`. Stalkers have no light, so the light cap never trims them.
     */
    beyondFullSize: { extraStalkerEveryDepths: 3, maxStalkers: 6 },

    /**
     * Tablet safety cap on light-emitting entities per cave: player + (exit + switch) per group +
     * torches + sentries. Sentries (dynamic lights) are trimmed first if a tuning edit exceeds it.
     */
    maxTotalLights: 40,
} as const;
