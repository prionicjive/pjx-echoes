import { TransitionConfig } from './TransitionConfig';

// No depth label and no Sentry pips in play (#136): the depth shows on the pause screen.
// Copy and timings (seconds) for the minimal in-game HUD (see HudOverlay.ts).
export const HudConfig = {
    muteLabel: 'Mute sound',
    unmuteLabel: 'Unmute sound',
    titleLabel: 'Pause and return to title',

    fadeInDuration: 0.5,
    fadeOutDuration: 0.25,

    fontFamily: TransitionConfig.fontFamily,
} as const;
