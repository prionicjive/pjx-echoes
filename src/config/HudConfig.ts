import { TransitionConfig } from './TransitionConfig';

// Copy and timings (seconds) for the minimal in-game HUD (see HudOverlay.ts).
export const HudConfig = {
    depthLabel: TransitionConfig.depthLabel,
    practiceLabel: 'PRACTICE',

    muteLabel: 'Mute sound',
    unmuteLabel: 'Unmute sound',
    titleLabel: 'Return to title and skins',

    fadeInDuration: 0.5,
    fadeOutDuration: 0.25,


    /** Sentry progress pips (under the depth label) */
    pipColor: '#BB32FF',
    pipFillDuration: 0.35,
    pipCompleteDuration: 0.9,

    /** Low-light warning vignette (`GameFeel.LowLight`): a dying-ember glow at the screen edges, `r, g, b`. */
    lowLightColor: '255, 96, 36',

    fontFamily: TransitionConfig.fontFamily,
} as const;
