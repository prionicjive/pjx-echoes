import { DEFAULT_LIDAR_PALETTE, LIDAR_PALETTES, type LidarPaletteName } from './LidarPalettes';

/** Colour stops of a pulse, by depth ratio 0 (origin) to 1 (max radius). */
export type LidarGradient = readonly { readonly t: number; readonly color: number }[];

/**
 * How one pulse looks: its colours, and its arc's width and trailing echo arcs (#207, the Ascendant sonar). Looks
 * only: every pulse scans, reveals and hits Stalkers the same way.
 */
export interface LidarPulseStyle {
    readonly gradient: LidarGradient;
    /** px stroke width of the expanding arc. */
    readonly arcThickness: number;
    /** Fainter arcs trailing the front: `lag` meters behind it, at `alpha` times its opacity, `thickness` px. */
    readonly echoArcs: readonly { readonly lag: number; readonly alpha: number; readonly thickness: number }[];
}

// Centralized LIDAR pulse configuration
export const LidarConfig = {
    // Expansion
    expansionSpeed: 10,        // meters per second
    maxRadius: 25,             // meters — maximum reach

    // Raycasting
    numRays: 360,              // number of rays cast at fire time

    // Color gradient (sampled by distance ratio 0→1 from center to edge): the default of the named palettes in
    // LidarPalettes (the others play under `?debug&lidar=<name>`).
    colorGradient: LIDAR_PALETTES[DEFAULT_LIDAR_PALETTE] as LidarGradient,

    // Wavefront arc
    arcThickness: 2,           // px stroke width for the expanding arc
    arcAlpha: 0.8,             // base alpha of the arc
    arcFadeStartRatio: 0.75,   // 0–1 fraction of maxRadius where arc alpha begins fading to 0

    // Arc fade-out (after reaching maxRadius)
    fadeOutDuration: 0,        // seconds for the arc to fade after reaching max radius

    // Edge glow (persistent "scanner tag" segments)
    glowThickness: 2,          // px stroke width for edge glows
    glowBaseAlpha: 1.0,        // base alpha when first activated
    glowDuration: 0,           // seconds before fade starts (0 = infinite / level lifetime)
    glowFadeDuration: 2.0,     // seconds for the fade-out (only used if glowDuration > 0)
    glowChunkSegments: 800,    // retained mode (glowDuration 0): sub-segments per Graphics chunk; only the newest chunk is rebuilt

    // Progressive reveal
    maxRadialSpan: 0.5,        // meters — a revealed stretch spanning more depth than this (a wall nearly parallel to the rays) is split so it unrolls behind the wavefront

    // Cooldown
    cooldown: 0.5,             // seconds before another pulse can fire

    // Sentry Echoes (Modes drawer, off by default): a Sentry's wall hit lights that wall for a moment.
    // Drawn in the LIDAR layer (unmasked in masked play), in the Sentry light's purple. See EdgeRevealLayer.
    sentryEcho: {
        reach: 3,              // meters of wall lit either side of the hit at most; an outside corner stops it sooner
        hold: 0.3,             // seconds at full alpha
        fade: 1.8,             // seconds of linear fade after the hold
        alpha: 0.9,
        thickness: 2,          // px stroke width
        maxPings: 64,          // live pings; the oldest is dropped beyond this
        mergeDistance: 0.75,   // meters: a hit this close to a young ping is dropped (a Sentry grazing a wall)...
        mergeWindow: 0.3,      // ...while that ping is younger than this (seconds)
        edgeSearch: 0.5,       // meters around the contact point searched for the wall edge
    },
};

/** The everyday pulse: `colorGradient`, one `arcThickness` arc, no echoes. */
export const DEFAULT_PULSE_STYLE: LidarPulseStyle = {
    gradient: LidarConfig.colorGradient,
    arcThickness: LidarConfig.arcThickness,
    echoArcs: [],
};

/** The everyday pulse in another named palette (`?debug&lidar=<name>`): same arc, no echoes. */
export function pulseStyleFor(palette: LidarPaletteName): LidarPulseStyle {
    return palette === DEFAULT_LIDAR_PALETTE ? DEFAULT_PULSE_STYLE : { ...DEFAULT_PULSE_STYLE, gradient: LIDAR_PALETTES[palette] };
}
