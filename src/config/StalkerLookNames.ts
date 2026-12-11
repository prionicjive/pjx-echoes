/**
 * The Stalker look names, pure (no PIXI): `DebugFlags` parses `?debug&stalker=` with these. The looks themselves are in
 * `StalkerLooksConfig`; the file naming follows the Sentry looks (#187): `stalker.json` is the default,
 * `stalker.<name>.json` a candidate.
 */
export const STALKER_LOOK_NAMES = ['default', 'void'] as const;

export type StalkerLookName = (typeof STALKER_LOOK_NAMES)[number];

/** The name of the look in stalker.json, the one normal play uses. */
export const DEFAULT_STALKER_LOOK: StalkerLookName = 'default';

export function isStalkerLookName(name: string | null): name is StalkerLookName {
    return (STALKER_LOOK_NAMES as readonly string[]).includes(name ?? '');
}
