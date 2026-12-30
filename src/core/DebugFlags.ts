import { DebugConfig } from '../config/DebugConfig.ts';
import { DEFAULT_SENTRY_LOOK, isSentryLookName, type SentryLookName } from '../config/SentryLookNames.ts';
import { DEFAULT_LIDAR_PALETTE, isLidarPaletteName, type LidarPaletteName } from '../config/LidarPalettes.ts';
import { DEFAULT_MOTE_PULL, MOTE_PULL_NAMES, type MotePullName } from '../config/MotesConfig.ts';
import { DEFAULT_STALKER_LOOK, isStalkerLookName, type StalkerLookName } from '../config/StalkerLookNames.ts';
import { parseFamilyParam } from '../config/GoogleFontParam.ts';
import { parseDepthParam } from './CaveLink.ts';
import { OnboardingConfig, isTeachStyle, type TeachStyle } from '../config/OnboardingConfig.ts';
import { CURRENT_UI_FONT, isUiFontId, isUiFontScope, type UiFontId, type UiFontScope } from '../config/UiFontCandidates.ts';

/**
 * The `?debug` flags as every reader sees them: read-only. In normal play (no `?debug`) this is the frozen
 * `DebugConfig` defaults, so a read is a plain property access and nothing can change it.
 *
 * Pure module (no `window` / `document`): `World` passes `location.search` in, so plain-Node tests can use it.
 * This is the only `?debug` parser (the `?debug`-only `depth=` override included): `World` builds the `?debug` overlay
 * (dev/DebugOverlay) only when it returns a writer.
 */
export interface DebugFlags {
    /** True when the page was opened with `?debug`. */
    readonly enabled: boolean;
    /** Wall Rim button. */
    readonly showWallRim: boolean;
    /** Collisions button. */
    readonly showCollisionMarkers: boolean;
    /** Wireframe button. */
    readonly showContourWireframe: boolean;
    /** Map Reveal button. */
    readonly showMapReveal: boolean;
    /** Stalker button: every Stalker runs the 'always knows' strategy instead of 'senses'. */
    readonly stalkerAlwaysKnows: boolean;
    /** Stalker speed button (#206 A/B): every Stalker hunts and wanders at the old speed (scale 1), live. */
    readonly stalkerOldSpeed: boolean;
    /** Hover Steer button (FEEL-7): the mouse steers without a button held. */
    readonly mouseHoverSteer: boolean;
    /** Glow button (#152 A/B): retained LIDAR glows stroked into Graphics chunks (the old path), from the next cave. */
    readonly lidarGlowStrokes: boolean;
    /** Shadows button (A/B): lights cast only their fixed rays, without the corner rays that make shadow edges exact. */
    readonly lightFixedRays: boolean;
    /** Snap button (FEEL-7): mouse steering stops snapping the velocity onto the cursor direction. */
    readonly mouseNoSnap: boolean;
    /** Turn button (A/B, v0.7.0 playtest): steering curves the velocity at a capped turn rate instead of snapping it (`Player.weightyTurn`). */
    readonly weightyTurn: boolean;
    /** Motes button: persistent motes all over the cave (`MoteLayer`). */
    readonly motes: boolean;
    /** Pull button: how strongly the orb draws in the motes (`MOTE_PULLS`), live. */
    readonly motePull: MotePullName;
    /**
     * Sentry look (#187 play-test): `?debug&sentry=<name>` (a `SentryLooks` name), read when a cave is built.
     * Not a toggle: the `?debug` Sentry button reloads the page with the next name. The default look without it.
     */
    readonly sentryLook: SentryLookName;
    /** Stalker look: `?debug&stalker=<name>` (a `StalkerLooks` name), like `sentryLook`; the Stalker look button reloads. */
    readonly stalkerLook: StalkerLookName;
    /**
     * UI font preview (#189): `?debug&font=<id>` (a `UiFontCandidates` id), the font the `?debug` Font button starts
     * from; `current` (the game's own font) without it. The button changes it live (`dev/UiFontPreview`).
     */
    readonly uiFont: UiFontId;
    /** `?debug&fontScope=title|all`: the preview font on every line of UI (the default) or on the titles only. */
    readonly uiFontScope: UiFontScope;
    /**
     * Any Google font by name for the UI text (#189 font browser): `?debug&gfont=Share+Tech`, loaded from Google's CSS
     * API (`dev/UiFontPreview`); null without it. `googleTitleFont` (`gtitle=`) does the same for the big titles.
     */
    readonly googleFont: string | null;
    readonly googleTitleFont: string | null;
    /** LIDAR palette (color consultation): `?debug&lidar=<name>` (a `LidarPalettes` name), like `sentryLook`; the LIDAR button reloads. */
    readonly lidarPalette: LidarPaletteName;
    /**
     * `?debug=hidden`: the panel opens collapsed to its Show pill (the playtest page's Play link, so a tester's first
     * look is the plain game; v0.7.0 playtest). Not a toggle: Show / Hide change it live.
     */
    readonly panel: 'shown' | 'hidden';
    /**
     * Onboarding (#256): `?debug&teach=quiet|brief|guided`, how the game explains itself (`OnboardingConfig`); the
     * default style without it. Not a toggle: the `?debug` Teach button reloads with the next. Under `?debug` the tips
     * are never saved as seen, so every reload teaches again.
     */
    readonly teachStyle: TeachStyle;
    /** `?debug&firstrun`: play as a brand-new player (Play leads into the tutorial rooms, no Skip). The First run button reloads. */
    readonly firstRun: boolean;
}

/** The on / off flags (`firstRun`, `teachStyle`, `sentryLook`, `stalkerLook`, `uiFont`, `uiFontScope`, `googleFont`, `googleTitleFont` and `lidarPalette` are set from the URL only). */
export type DebugToggleKey = Exclude<{ [K in keyof DebugFlags]: DebugFlags[K] extends boolean ? K : never }[keyof DebugFlags], 'enabled' | 'firstRun'>;

/** The only writer. Handed to the `?debug` overlay alone, and only exists under `?debug`. */
export interface DebugToggles {
    /** Flips one flag and returns its new value. */
    toggle(key: DebugToggleKey): boolean;
    /** Moves on to the next mote pull strength. */
    nextMotePull(): void;
}

export interface DebugSetup {
    flags: DebugFlags;
    /** Null without `?debug`: nothing can change the flags. */
    toggles: DebugToggles | null;
    /**
     * `?debug&depth=N`: build the first procedural cave at depth N instead of the saved progress (with `?seed=`,
     * a cave reproduces on any device; a shared cave link, `CaveLink`, carries the depth without `?debug`).
     * Null without `?debug` or for anything but an integer 1..999.
     * Never saved: `GameFlow` hands it to the first procedural cave only.
     */
    depthOverride: number | null;
}

const DEBUG_FLAGS_OFF: DebugFlags = Object.freeze({
    enabled: false, ...DebugConfig, motePull: DEFAULT_MOTE_PULL, sentryLook: DEFAULT_SENTRY_LOOK, stalkerLook: DEFAULT_STALKER_LOOK,
    uiFont: CURRENT_UI_FONT, uiFontScope: 'all', googleFont: null, googleTitleFont: null, lidarPalette: DEFAULT_LIDAR_PALETTE,
    panel: 'shown', teachStyle: OnboardingConfig.defaultStyle, firstRun: false,
});

/** `?debug` present in a `location.search` string (same `.has` rule as `?leakcheck`). */
function isDebugRequested(search: string): boolean {
    return new URLSearchParams(search).has('debug');
}

/**
 * Flags for a page opened with `search`. Without `?debug` this is the shared frozen defaults and no writer;
 * with it, a fresh mutable state per call (only reachable through the returned read-only view and `toggles`).
 */
export function createDebugFlags(search: string): DebugSetup {
    if (!isDebugRequested(search)) return { flags: DEBUG_FLAGS_OFF, toggles: null, depthOverride: null };

    const params = new URLSearchParams(search);
    const sentry = params.get('sentry');
    const stalker = params.get('stalker');
    const font = params.get('font');
    const fontScope = params.get('fontScope');
    const lidar = params.get('lidar');
    const state: { -readonly [K in keyof DebugFlags]: DebugFlags[K] } = {
        ...DEBUG_FLAGS_OFF, enabled: true, sentryLook: isSentryLookName(sentry) ? sentry : DEFAULT_SENTRY_LOOK,
        stalkerLook: isStalkerLookName(stalker) ? stalker : DEFAULT_STALKER_LOOK,
        uiFont: isUiFontId(font) ? font : CURRENT_UI_FONT,
        uiFontScope: isUiFontScope(fontScope) ? fontScope : DEBUG_FLAGS_OFF.uiFontScope,
        googleFont: parseFamilyParam(params.get('gfont')),
        googleTitleFont: parseFamilyParam(params.get('gtitle')),
        lidarPalette: isLidarPaletteName(lidar) ? lidar : DEFAULT_LIDAR_PALETTE,
        panel: params.get('debug') === 'hidden' ? 'hidden' : 'shown',
        teachStyle: isTeachStyle(params.get('teach')) ? params.get('teach') as TeachStyle : OnboardingConfig.defaultStyle,
        firstRun: params.has('firstrun'),
    };
    return {
        flags: state,
        toggles: {
            toggle(key) {
                state[key] = !state[key];
                return state[key];
            },
            nextMotePull() {
                state.motePull = MOTE_PULL_NAMES[(MOTE_PULL_NAMES.indexOf(state.motePull) + 1) % MOTE_PULL_NAMES.length];
            },
        },
        depthOverride: parseDepthParam(search),
    };
}
