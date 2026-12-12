import type { LidarGradient } from './LidarConfig';

/**
 * The everyday LIDAR gradients, by name (colour consultation, 2026-12-12): pure, no PIXI. `LidarConfig.colorGradient`
 * is the default one; `?debug&lidar=<name>` (the `?debug` LIDAR button) plays another, to compare in game. Sampled by
 * distance ratio 0 (the origin) to 1 (max radius). Every option except `rainbow` reads distance by lightness first
 * (bright near, dim far) and keeps out of the hues the entities own (OKLCH: Stalker red 24°, torch gold 92°, exit
 * green 141°, player cyan 215°, Sentry violet 311°).
 */
export const LIDAR_PALETTES = {
    /** Owner's pick: one hue the LIDAR owns, ~270°, the gap between the player's cyan and the Sentry's violet. */
    indigo: [
        { t: 0.0, color: 0xdfe4ff },  // pale periwinkle near the player
        { t: 0.3, color: 0x8fa2ff },  // periwinkle
        { t: 0.6, color: 0x4a5cf0 },  // indigo
        { t: 1.0, color: 0x3a2fb0 },  // deep indigo at max radius
    ],
    /** The warm-near, cool-far story of `rainbow` at about a third of its chroma. */
    tamed: [
        { t: 0.0, color: 0xffe0b0 },  // cream
        { t: 0.3, color: 0xd8e8c0 },  // pale sage
        { t: 0.6, color: 0x9fd6cc },  // sea glass
        { t: 1.0, color: 0x5a78c8 },  // periwinkle
    ],
    /** Atmospheric perspective, near-neutral: warm white to slate. */
    aerial: [
        { t: 0.0, color: 0xfff2dc },  // warm white
        { t: 0.3, color: 0xc4d4e4 },  // mist
        { t: 0.6, color: 0x6f8fb5 },  // steel
        { t: 1.0, color: 0x3b4f8f },  // slate
    ],
    /** The original full-chroma gradient (through v0.7): crosses the torch, exit and player hues. */
    rainbow: [
        { t: 0.0, color: 0xffaa00 },  // warm orange
        { t: 0.3, color: 0xaaff00 },  // yellow-green
        { t: 0.6, color: 0x00ff88 },  // green
        { t: 1.0, color: 0x0044ff },  // cool blue
    ],
} as const satisfies Record<string, LidarGradient>;

export type LidarPaletteName = keyof typeof LIDAR_PALETTES;

/** The names in button order (the default first). */
export const LIDAR_PALETTE_NAMES = Object.keys(LIDAR_PALETTES) as LidarPaletteName[];

/** The palette normal play uses. */
export const DEFAULT_LIDAR_PALETTE: LidarPaletteName = 'indigo';

export function isLidarPaletteName(name: string | null): name is LidarPaletteName {
    return name !== null && Object.prototype.hasOwnProperty.call(LIDAR_PALETTES, name);
}
