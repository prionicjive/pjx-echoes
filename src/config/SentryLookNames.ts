/**
 * The Sentry look names (#187), pure (no PIXI): `DebugFlags` parses `?debug&sentry=` with these. The looks themselves
 * are in `SentryLooksConfig`.
 */
export const SENTRY_LOOK_NAMES = ['default', 'nebula', 'shard', 'void', 'watcher', 'maw'] as const;

export type SentryLookName = (typeof SENTRY_LOOK_NAMES)[number];

/** The look in sentry.json, the one normal play uses (the entity editor's file, unchanged by #187). */
export const DEFAULT_SENTRY_LOOK: SentryLookName = 'default';

export function isSentryLookName(name: string | null): name is SentryLookName {
    return (SENTRY_LOOK_NAMES as readonly string[]).includes(name ?? '');
}
