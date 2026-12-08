// Timings (seconds) and copy for the level-transition overlay.
// (The opening reveal is handled by the intro screen: see IntroConfig.)
export const TransitionConfig = {
    // Level exit: fade in -> (swap level while covered) -> hold -> fade out
    fadeInDuration: 0.5,
    holdDuration: 1.2,
    fadeOutDuration: 0.6,

    depthLabel: 'DEPTH',

    // The player's light went out: this card covers, the same cave rebuilds behind it, then it reveals. A slower fade
    // in than an exit's, so the light visibly goes out first; fade out reuses `fadeOutDuration`.
    // The card shows no title, only a line from the negative aphorisms file (small, so it reads as a quote), with
    // the cave's label under it. The hold is long enough to read a line.
    death: {
        /** One line per row, editable without code (`Aphorisms.parseAphorisms`; `#` lines are comments). */
        aphorismsUrl: 'text/negative-aphorisms.txt',
        /** Used until the file loads, or if it is missing or empty. */
        fallbackAphorisms: ['Every flame is borrowed from the dark.'],
        fadeInDuration: 1.0,
        holdDuration: 3.2,
    },

    // Rotating atmospheric subtitles (never repeats the same line back to back)
    flavorText: [
        'The dark remembers your footsteps.',
        'Something stirs below.',
        'How deep does it go? No one knows.',
        'The walls breathe in the silence.',
        'Light is a promise. Keep it.',
        'Deeper, where the sound goes to die.',
        'The cave has not finished with you.',
        'Every passage forgets its way home.',
    ],

    fontFamily: 'Jersey10, UbuntuMono, monospace',
} as const;
