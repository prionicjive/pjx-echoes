import { TransitionConfig } from './TransitionConfig';

// Copy and timings (seconds) for the minimal in-game HUD (see HudOverlay.ts).
export const HudConfig = {
    depthLabel: TransitionConfig.depthLabel,

    muteLabel: 'Mute sound',
    unmuteLabel: 'Unmute sound',
    titleLabel: 'Return to title and skins',

    fadeInDuration: 0.5,
    fadeOutDuration: 0.25,

    /** Debug text is pushed below the HUD row (px) so the two never overlap. */
    debugTextOffsetY: 56,

    fontFamily: TransitionConfig.fontFamily,
} as const;
