import { EntityType } from '../entities/types';
import { presetForLookFile } from './EntitiesConfig';
import ascendant from './entities/player.ascendant.json';
import type { ParticleEffectType } from '../particles/types';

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
};
