/**
 * The Stalker look names, pure (no PIXI): `DebugFlags` parses `?debug&stalker=` with these. The looks themselves are in
 * `StalkerLooksConfig`; the file naming follows the Sentry looks (#187): `stalker.json` is what the game plays,
 * `stalker.<name>.json` another look (`stalker.default.json`: the original disc).
 */
export const STALKER_LOOK_NAMES = ['void', 'default', 'watcher', 'maw'] as const;

export type StalkerLookName = (typeof STALKER_LOOK_NAMES)[number];

/** The name of the look in stalker.json, the one normal play uses. */
export const DEFAULT_STALKER_LOOK: StalkerLookName = 'void';

export function isStalkerLookName(name: string | null): name is StalkerLookName {
    return (STALKER_LOOK_NAMES as readonly string[]).includes(name ?? '');
}
