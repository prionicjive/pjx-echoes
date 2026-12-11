import { EntityType } from '../entities/types';
import { EntitiesConfig, type EntityPreset, presetForLookFile } from './EntitiesConfig';
import nebula from './entities/sentry.nebula.json';
import voidLook from './entities/sentry.void.json';
import type { SentryLookName } from './SentryLookNames';

/**
 * Sentry looks (#187): each is a full entity look file (texture, tint, size, light, particle effect, collision shapes
 * matching the silhouette; the #191 format). `sentry.json` is the look normal play uses ("shard"); the others are
 * play-test candidates, picked with `?debug&sentry=<name>` (the `?debug` Sentry button cycles them, reloading the
 * page). Gameplay (count, pickup, reveal) is the same for all. To adopt a candidate, copy its file over sentry.json.
 *
 * The shard and void outlines come from scripts/sentry-art.py, which draws each texture from the same outline, so the
 * body is the shape the player sees.
 */
export const SentryLooks = {
    /** A slowly turning seven-spike crystal, magenta glare, sparks thrown off its points (sentry.json). */
    shard: EntitiesConfig.Sentry,
    /** A black maw with a burning violet rim, torn wisps spiralling into it. */
    void: presetForLookFile(EntityType.Sentry, voidLook, 'sentry.void.json'),
    /** The old disc as a hot core inside a swirling cloud it leaves behind. */
    nebula: presetForLookFile(EntityType.Sentry, nebula, 'sentry.nebula.json'),
} satisfies Record<SentryLookName, EntityPreset>;
