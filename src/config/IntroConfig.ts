import { TransitionConfig } from './TransitionConfig';

// Copy, timings (seconds) and look of the title / skin-picker screen shown on boot.
export const IntroConfig = {
    title: 'ECHOES',
    tagline: 'Navigate the unknown and unseen.',
    skinsLabel: 'Choose your light',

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
