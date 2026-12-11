import { EntityType } from '../entities/types';
import { EntitiesConfig, type EntityPreset, presetForLookFile } from './EntitiesConfig';
import original from './entities/stalker.default.json';
import maw from './entities/stalker.maw.json';
import watcher from './entities/stalker.watcher.json';
import type { StalkerLookName } from './StalkerLookNames';

/**
 * Stalker looks: each is a full entity look file (the #191 format, named like the Sentry looks of #187). `stalker.json`
 * is the look normal play uses, the red-black Void (owner's pick, 2026-12-11); `stalker.default.json` keeps the
 * pre-#197 crimson disc; the others are play-test candidates. Pick one with `?debug&stalker=<name>` (the `?debug`
 * Stalker look button cycles them, reloading the page). Every look keeps the same body (a 0.35 m circle, which
 * `Config.Stalker.radius` and the LIDAR hit test read) and only the art, tint and particles change; the neon Watcher and Maw also carry a dim red light (owner's
 * choice), while stalker.json and the original stay lightless.
 * To adopt another, copy its file over stalker.json.
 */
export const StalkerLooks = {
    /** The Sentry Void maw (#187) tinted red and black: its texture and wisps, recoloured (stalker.json). */
    void: EntitiesConfig.Stalker,
    /** The original crimson disc (stalker.default.json). */
    default: presetForLookFile(EntityType.Stalker, original, 'stalker.default.json'),
    /** Neon vector eye with sonar rings sweeping out from it (art and `WatcherPulse` from #187's scripts/neon-art.py). */
    watcher: presetForLookFile(EntityType.Stalker, watcher, 'stalker.watcher.json'),
    /** Neon vector maw with sparks spiralling into it (art and `MawSparks` from #187's scripts/neon-art.py). */
    maw: presetForLookFile(EntityType.Stalker, maw, 'stalker.maw.json'),
} satisfies Record<StalkerLookName, EntityPreset>;
