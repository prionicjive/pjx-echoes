// Centralized LIDAR pulse configuration
export const LidarConfig = {
    // Expansion
    expansionSpeed: 10,        // meters per second
    maxRadius: 25,             // meters — maximum reach

    // Raycasting
    numRays: 360,              // number of rays cast at fire time

    // Color gradient (sampled by distance ratio 0→1 from center to edge)
    colorGradient: [
        { t: 0.0, color: 0xFFAA00 },  // warm orange near player
        { t: 0.3, color: 0xAAFF00 },  // yellow-green
        { t: 0.6, color: 0x00FF88 },  // green
        { t: 1.0, color: 0x0044FF },  // cool blue at max radius
    ],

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
    // Drawn in the LIDAR layer (unmasked in Hardcore Mode), in the Sentry light's purple. See EdgeRevealLayer.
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
