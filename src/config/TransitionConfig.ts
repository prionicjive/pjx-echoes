// Timings (seconds) and copy for the level-transition overlay.
// (The opening reveal is handled by the intro screen: see IntroConfig.)
export const TransitionConfig = {
    // Level exit: fade in -> (swap level while covered) -> hold -> fade out
    fadeInDuration: 0.5,
    holdDuration: 1.2,
    fadeOutDuration: 0.6,

    depthLabel: 'DEPTH',

    /**
     * Any card's hold (exit or light-out) can be cut short: a tap / click on the card, Space, Esc, or gamepad A / RB /
     * Start. Not in its first `skipAfterSeconds`, so a press made in a hurry cannot skip a card nobody has seen.
     */
    skipAfterSeconds: 0.35,

    // Going deeper: the card's subtitle under DEPTH N is a line from the positive aphorisms file (never the same line
    // twice in a row). The practice hand-off and practice rooms with a subtitle keep theirs.
    exit: {
        /** One line per row, editable without code (`Aphorisms.parseAphorisms`; `#` lines are comments). */
        aphorismsUrl: 'text/positive-aphorisms.txt',
        /** Used until the file loads, or if it is missing or empty. */
        fallbackAphorisms: ['Every step down is a step you chose.'],
    },

    // The player's light went out: the music falls silent (`AudioManager.silenceMusic`, so the `lightOut` sound rings
    // alone), this card covers, the same cave rebuilds behind it, then it reveals. A slower fade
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

    fontFamily: 'Jersey10, UbuntuMono, monospace',
} as const;
