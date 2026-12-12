import { TransitionConfig } from './TransitionConfig';
import type { ModeFlag } from '../storage/ModeSettings';
import type { ControlFlag } from '../storage/ControlSettings';

/** One Modes drawer switch: the `ModeSettings` flag it binds and its copy (keep the description to one line). */
export interface ModeRow {
    key: ModeFlag;
    label: string;
    description: string;
}

/** One Controls switch in the same drawer, bound to a `ControlSettings` flag (#142). */
export interface ControlRow {
    key: ControlFlag;
    label: string;
    description: string;
}

// Copy, timings (seconds) and look of the title screen shown on boot (and as the pause menu).
export const IntroConfig = {
    title: 'ECHOES',
    tagline: 'Navigate the unknown and unseen.',

    playLabel: 'Play',
    /** Shown instead of playLabel once the player has completed at least one level ("Continue — Depth N"). */
    continueLabel: 'Continue — Depth',
    /** Play label when the intro is re-opened mid-cave from the HUD (the cave is NOT reset). */
    resumeLabel: 'Resume — Depth',
    /** Secondary button: shown on boot. */
    practiceLabel: 'Practice',
    /** Secondary button when the intro is re-opened mid-practice (hands off to normal play). */
    skipPracticeLabel: 'Skip practice',
    /** Play label when re-opened mid-practice; the room number is appended ("Resume — Practice 2 / 3"). */
    resumePracticeLabel: 'Resume — Practice',

    /** Pause screen in a procedural cave (#145): copies a `?seed=&depth=` link that reopens this exact cave. */
    caveLink: {
        label: 'Copy cave link',
        copiedLabel: 'Link copied',
        /** The clipboard was unavailable or refused: the link shows, selected, in a field under the button. */
        manualLabel: 'Copy the link below',
        fieldLabel: 'Cave link',
    },

    /** Gamepad menu navigation (see input/MenuPad): stick thresholds are after the input deadzone, 0..1. */
    nav: {
        stickEngage: 0.5,
        stickRelease: 0.3,
        /** Held direction: first repeat after this long, then every `repeatIntervalMs`. */
        repeatDelayMs: 380,
        repeatIntervalMs: 140,
    },

    muteLabel: 'Mute sound',
    unmuteLabel: 'Unmute sound',

    /** Modes drawer (`ModesDrawer`): the top-left trigger and one switch row per `ModeSettings` flag. */
    modes: {
        buttonLabel: 'Modes',
        title: 'Modes',
        closeLabel: 'Close modes',
        /** Appended to the trigger's aria-label when modes are on ("Modes — Full Sight on"). */
        activeSuffix: 'on',
        /** Add a modifier: a `ModeSettingsData` boolean + one row here. Order = drawer order. */
        rows: [
            { key: 'unmasked', label: 'Full Sight', description: 'See every lit area, not only your own light' },
            { key: 'wander', label: 'Wander Mode', description: 'No Stalkers, and your light never fades' },
            { key: 'sentryEchoes', label: 'Sentry Echoes', description: 'Walls glow where Sentries bounce' },
        ] as const satisfies readonly ModeRow[],
        /** Controls section under the modes (#142): one scheme switch per device; touch has none (O-1). */
        controlsTitle: 'Controls',
        controlRows: [
            { key: 'padThrust', label: 'Gamepad Thrust', description: 'Stick aims, A thrusts; Y or RB fire LIDAR' },
            { key: 'mouseFollow', label: 'Mouse Follow', description: 'Your light follows the cursor, no button needed' },
        ] as const satisfies readonly ControlRow[],
        /** Drawer slide in / out (reduced motion: a fade only). */
        openDuration: 0.35,
        closeDuration: 0.25,
        /** While open the scrim lightens and the intro panel dims, so the mode previews live on the cave. */
        scrimCenterAlpha: 0.22,
        scrimEdgeAlpha: 0.5,
        panelDimAlpha: 0.15,
        /** At or above this the drawer is a right side sheet; below it (phones in portrait) a bottom sheet. */
        sideSheetQuery: '(min-width: 48rem), (orientation: landscape)',
    },

    /** The black boot cover fades out underneath the intro over this long, revealing the dim cave. */
    underlayFadeDuration: 0.6,
    /** Intro content fades/rises in, staggered per element. */
    revealDuration: 0.7,
    revealStagger: 0.12,
    /** Play: intro content + scrim fade out onto the opening cave; input unlocks when it completes. */
    dismissDuration: 0.9,

    /** Dim scrim over the live cave (0..1 alpha at the center / edges of the screen). */
    scrimCenterAlpha: 0.62,
    scrimEdgeAlpha: 0.88,

    fontFamily: TransitionConfig.fontFamily,
} as const;
