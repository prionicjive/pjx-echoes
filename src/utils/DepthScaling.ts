import {
    DepthKeyframe,
    DepthScalingConfig,
    DepthTuning,
    ProcGenLevelOptions,
    ProcGenLevelsConfig,
} from '../config/ProcGenLevelsConfig';
import { StalkerConfig } from '../config/StalkerConfig';

/**
 * No Stalker spawns within this distance of the player (meters), whatever the cave's scaled distance: one step past
 * its hearing range, so the first LIDAR pulse from the spawn can never call one over.
 */
export const STALKER_SPAWN_FLOOR = Math.ceil(StalkerConfig.senses.hearRange) + 1;

/** Concise description of a resolved cave, for the debug overlay and tooling. */
export interface DepthSummary {
    depth: number;
    width: number;
    height: number;
    percentOpen: number;
    numExits: number;
    torches: number;
    sentries: number;
    sentryTarget: number;
    /** Stalkers have no light: not part of `totalLights`. */
    stalkers: number;
    /** player + (exit + switch) per group + torches + sentries */
    totalLights: number;
}

export interface ResolvedProcGen {
    options: ProcGenLevelOptions;
    /** Sentries needed for the map reveal (World still clamps it to the Sentries that spawned). */
    sentryTarget: number;
    summary: DepthSummary;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** The full-size keyframe: Standard's own values plus the configured full-size counts. */
function fullSizeKeyframe(): DepthKeyframe {
    const standard = ProcGenLevelsConfig.Standard;
    const walk = standard.MapGeneration.Options;
    return {
        depth: DepthScalingConfig.fullSizeDepth,
        size: standard.Dimensions.width,
        percentOpen: walk.percentOpen,
        maxWalkers: walk.maxWalkers,
        numExits: standard.numExits,
        radiusAroundExitForGates: standard.radiusAroundExitForGates,
        ...DepthScalingConfig.fullSize,
    };
}

/** Linearly interpolates the tuning for `depth` (clamped: before the first / after the last keyframe it holds). */
function interpolateTuning(depth: number): DepthTuning {
    const frames = [...DepthScalingConfig.ramp, fullSizeKeyframe()];
    const first = frames[0];
    const last = frames[frames.length - 1];
    if (depth <= first.depth) return first;
    if (depth >= last.depth) return last;

    let hi = 1;
    while (frames[hi].depth < depth) hi++;
    const a = frames[hi - 1];
    const b = frames[hi];
    const t = (depth - a.depth) / (b.depth - a.depth);
    const int = (key: keyof DepthTuning) => Math.round(lerp(a[key], b[key], t));

    return {
        size: Math.round(lerp(a.size, b.size, t) / 2) * 2, // even, so the cave centre is a tile edge
        percentOpen: Math.round(lerp(a.percentOpen, b.percentOpen, t) * 1000) / 1000,
        maxWalkers: int('maxWalkers'),
        numExits: int('numExits'),
        radiusAroundExitForGates: int('radiusAroundExitForGates'),
        torches: int('torches'),
        sentries: int('sentries'),
        sentryTarget: int('sentryTarget'),
        stalkers: int('stalkers'),
    };
}

/**
 * Resolves the procedural cave options for a depth (levelsCompleted + 1). Pure and deterministic: the same
 * depth always yields the same options, so (seed, depth) fully determines a cave. Depths at or beyond
 * `fullSizeDepth` are the same cave (inside the size and light caps) with more Stalkers (`beyondFullSize`).
 */
export function resolveProcGenForDepth(depth: number): ResolvedProcGen {
    const d = Number.isFinite(depth) ? Math.max(1, Math.floor(depth)) : 1;
    const tuning = { ...interpolateTuning(d) };
    // Past full size only the hunt grows (`beyondFullSize`)
    const beyond = DepthScalingConfig.beyondFullSize;
    if (d > DepthScalingConfig.fullSizeDepth) {
        const extra = Math.floor((d - DepthScalingConfig.fullSizeDepth) / beyond.extraStalkerEveryDepths);
        tuning.stalkers = Math.max(tuning.stalkers, Math.min(beyond.maxStalkers, tuning.stalkers + extra));
    }
    const standard = ProcGenLevelsConfig.Standard;
    const walk = standard.MapGeneration.Options;

    // Keep Standard's proportions: distances scale with the cave size
    const scale = tuning.size / standard.Dimensions.width;
    const scaled = (value: number) => Math.max(1, Math.round(value * scale));

    // Light budget: trim Sentries (the costly dynamic lights) first if tuning ever exceeds the cap
    const fixedLights = 1 + 2 * tuning.numExits + tuning.torches;
    const sentries = Math.max(0, Math.min(tuning.sentries, DepthScalingConfig.maxTotalLights - fixedLights));

    const options: ProcGenLevelOptions = {
        ...standard,
        Dimensions: { width: tuning.size, height: tuning.size },
        minDistanceBetweenPlayerSpawnAndExit: scaled(standard.minDistanceBetweenPlayerSpawnAndExit),
        minDistanceBetweenSwitchAndExit: scaled(standard.minDistanceBetweenSwitchAndExit),
        minDistanceBetweenExits: scaled(standard.minDistanceBetweenExits),
        minDistanceBetweenPlayerSpawnAndStalker: Math.max(STALKER_SPAWN_FLOOR, scaled(standard.minDistanceBetweenPlayerSpawnAndStalker)),
        radiusAroundExitForGates: tuning.radiusAroundExitForGates,
        numExits: tuning.numExits,
        torchCount: tuning.torches,
        sentryCount: sentries,
        stalkerCount: tuning.stalkers,
        MapGeneration: {
            type: 'DrunkardsWalkWithSmoothing',
            Options: {
                ...walk,
                percentOpen: tuning.percentOpen,
                maxWalkers: tuning.maxWalkers,
            },
        },
    };

    return {
        options,
        sentryTarget: Math.min(tuning.sentryTarget, sentries),
        summary: {
            depth: d,
            width: tuning.size,
            height: tuning.size,
            percentOpen: tuning.percentOpen,
            numExits: tuning.numExits,
            torches: tuning.torches,
            sentries,
            sentryTarget: Math.min(tuning.sentryTarget, sentries),
            stalkers: tuning.stalkers,
            totalLights: fixedLights + sentries,
        },
    };
}
