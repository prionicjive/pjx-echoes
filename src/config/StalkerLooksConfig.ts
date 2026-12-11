import { EntityType } from '../entities/types';
import { EntitiesConfig, type EntityPreset, presetForLookFile } from './EntitiesConfig';
import voidLook from './entities/stalker.void.json';
import type { StalkerLookName } from './StalkerLookNames';

/**
 * Stalker looks: each is a full entity look file (the #191 format, named like the Sentry looks of #187). `stalker.json`
 * is the look normal play uses ("default"); the others are play-test candidates, picked with `?debug&stalker=<name>`
 * (the `?debug` Stalker look button cycles them, reloading the page). Every look keeps the default's body (a 0.35 m
 * circle, which `Config.Stalker.radius` and the LIDAR hit test read) and stays lightless; only the art, tint and
 * particles change. To adopt a candidate, copy its file over stalker.json.
 */
export const StalkerLooks = {
    /** The crimson disc (stalker.json). */
    default: EntitiesConfig.Stalker,
    /** A black maw with a burning crimson thorned rim, torn red smoke dragged into it and blackening (scripts/stalker-art.py). */
    void: presetForLookFile(EntityType.Stalker, voidLook, 'stalker.void.json'),
} satisfies Record<StalkerLookName, EntityPreset>;

/**
 * What each look changes beyond its file (drawing only; the glow is `Config.Stalker.glow`, never a light):
 * - `spin`: how fast the sprite turns while calm, rad/s (the body keeps its own angle). The glow's tempo multiplies it,
 *   so a hunting Void Stalker churns faster. 0 keeps the default disc still, as it always was.
 * - `haloAlpha`: multiplies the breathing halo's alpha, so a dark look is not washed red by its own glow.
 */
export const StalkerLookDrawing = {
    default: { spin: 0, haloAlpha: 1 },
    void: { spin: -0.6, haloAlpha: 0.45 },
} satisfies Record<StalkerLookName, { spin: number; haloAlpha: number }>;
