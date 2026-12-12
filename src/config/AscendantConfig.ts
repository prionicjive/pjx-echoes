import { EntityType } from '../entities/types';
import { presetForLookFile } from './EntitiesConfig';
import ascendant from './entities/player.ascendant.json';
import type { ParticleEffectType } from '../particles/types';
import { LidarConfig, type LidarPulseStyle } from './LidarConfig';

/**
 * The Ascendant look (#207): killing a cave's last Stalker empowers the player's orb for the rest of that cave, a look
 * only (no gameplay change; the next cave, or a light-out restart, builds a plain orb again). The look is
 * `player.ascendant.json` (edit it in the entity editor): its sprite texture and tint, its light's colours, alpha and
 * timings, and its trail effect. Its body and the light's radius / rays are not used: the body stays the player's,
 * and the light's radius is the player's health.
 */
export const AscendantConfig = {
    look: presetForLookFile(EntityType.Player, ascendant, 'player.ascendant.json'),
    /** Sparks that orbit the orb and curl upward, beside the trail, while ascended. */
    motes: 'AscendantMotes' as ParticleEffectType,
    /** The ascension itself: a spark flare and a swelling ring from the orb. */
    bursts: ['AscendantRing', 'AscendantBurst'] as readonly ParticleEffectType[],
    /** The light grows to this many times its drawn radius (owner, 2026-12-12: "much bigger"), easing in over `lightScaleDuration` s. */
    lightScale: 1.8,
    lightScaleDuration: 1.2,
    /**
     * The Ascendant sonar: the player's LIDAR pulses while ascended, recoloured (pale gold at the orb, ice cyan, azure,
     * indigo at the edge) with a thicker front and two trailing echo arcs. Walls it reveals keep these colours.
     */
    sonar: {
        gradient: [
            { t: 0.0, color: 0xfff1b0 },
            { t: 0.15, color: 0x9ff8ff },
            { t: 0.45, color: 0x32ddff },
            { t: 0.75, color: 0x2a7bff },
            { t: 1.0, color: 0x6a2cff },
        ],
        arcThickness: LidarConfig.arcThickness * 1.5,
        echoArcs: [
            { lag: 1.2, alpha: 0.5, thickness: 2 },
            { lag: 2.6, alpha: 0.22, thickness: 1.5 },
        ],
    } satisfies LidarPulseStyle as LidarPulseStyle,
};
