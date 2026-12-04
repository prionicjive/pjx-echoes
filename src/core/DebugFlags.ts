import { DebugConfig } from '../config/DebugConfig.ts';

/**
 * The `?debug` flags as every reader sees them: read-only. In normal play (no `?debug`) this is the frozen
 * `DebugConfig` defaults, so a read is a plain property access and nothing can change it.
 *
 * Pure module (no `window` / `document`): `World` passes `location.search` in, so plain-Node tests can use it.
 */
export interface DebugFlags {
    /** True when the page was opened with `?debug`. */
    readonly enabled: boolean;
    /** Backtick. */
    readonly showDebugText: boolean;
    /** Key 1 (also gated by the `?perf` Lights toggle, see `StageLayers.syncLightsVisibility`). */
    readonly showLights: boolean;
    /** Key 2. */
    readonly showWallRim: boolean;
    /** Key 3. */
    readonly showCollisionMarkers: boolean;
    /** Key 4: entities only visible inside the player's light polygon. */
    readonly onlyDisplayInPlayerView: boolean;
    /** Key 5. */
    readonly showContourWireframe: boolean;
    /** Key 6. */
    readonly showMapReveal: boolean;
}

export type DebugToggleKey = Exclude<keyof DebugFlags, 'enabled'>;

/** The only writer. Handed to `DebugOverlay` alone, and only exists under `?debug`. */
export interface DebugToggles {
    /** Flips one flag and returns its new value. */
    toggle(key: DebugToggleKey): boolean;
}

export interface DebugSetup {
    flags: DebugFlags;
    /** Null without `?debug`: nothing can change the flags. */
    toggles: DebugToggles | null;
}

const DEBUG_FLAGS_OFF: DebugFlags = Object.freeze({ enabled: false, ...DebugConfig });

/** `?debug` present in a `location.search` string (same `.has` rule as `?perf` / `?leakcheck`). */
function isDebugRequested(search: string): boolean {
    return new URLSearchParams(search).has('debug');
}

/**
 * Flags for a page opened with `search`. Without `?debug` this is the shared frozen defaults and no writer;
 * with it, a fresh mutable state per call (only reachable through the returned read-only view and `toggles`).
 */
export function createDebugFlags(search: string): DebugSetup {
    if (!isDebugRequested(search)) return { flags: DEBUG_FLAGS_OFF, toggles: null };

    const state: { -readonly [K in keyof DebugFlags]: DebugFlags[K] } = { ...DEBUG_FLAGS_OFF, enabled: true };
    return {
        flags: state,
        toggles: {
            toggle(key) {
                state[key] = !state[key];
                return state[key];
            },
        },
    };
}
