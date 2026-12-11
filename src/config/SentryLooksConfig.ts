import { EntityType } from '../entities/types';
import { EntitiesConfig, type EntityPreset, presetForLookFile } from './EntitiesConfig';
import nebula from './entities/sentry.nebula.json';
import shard from './entities/sentry.shard.json';
import voidLook from './entities/sentry.void.json';
import watcher from './entities/sentry.watcher.json';
import maw from './entities/sentry.maw.json';
import type { SentryLookName } from './SentryLookNames';

/**
 * Sentry looks (#187): each is a full entity look file (texture, tint, size, light, particle effect, collision shapes
 * matching the silhouette; the #191 format). `sentry.json` is the default look normal play uses, kept as the entity
 * editor writes it (owner, 2026-12-11); the others are alternative look files, picked with `?debug&sentry=<name>` (the `?debug` Sentry button cycles them, reloading the
 * page). Gameplay (count, pickup, reveal) is the same for all. To adopt a candidate, copy its file over sentry.json.
 *
 * The shard and void outlines come from scripts/sentry-art.py, which draws each texture from the same outline, so the
 * body is the shape the player sees.
 */
export const SentryLooks = {
    /** The game's default look, sentry.json as the entity editor writes it (the violet disc and its trail). */
    default: EntitiesConfig.Sentry,
    /** The old disc as a hot core inside a swirling purple-magenta cloud it leaves behind (the owner's favourite). */
    nebula: presetForLookFile(EntityType.Sentry, nebula, 'sentry.nebula.json'),
    /** A slowly turning seven-spike crystal, magenta glare, sparks thrown off its points. */
    shard: presetForLookFile(EntityType.Sentry, shard, 'sentry.shard.json'),
    /** A black maw with a burning violet rim, torn wisps spiralling into it. */
    void: presetForLookFile(EntityType.Sentry, voidLook, 'sentry.void.json'),
    /** Neon vector (owner, 2026-12-11): a red slit-pupil eye in broken rings, neon rings pulsing out of it. */
    watcher: presetForLookFile(EntityType.Sentry, watcher, 'sentry.watcher.json'),
    /** Neon vector: a red toothed maw, neon sparks spiralling in, a twitchy red glare. */
    maw: presetForLookFile(EntityType.Sentry, maw, 'sentry.maw.json'),
} satisfies Record<SentryLookName, EntityPreset>;
