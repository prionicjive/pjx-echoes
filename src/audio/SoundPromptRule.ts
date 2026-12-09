// When to ask a gamepad player for one tap to turn on sound (#158). Pure: no DOM, no Howler.
//
// WebKit never counts a gamepad press as a user activation, so a player who only uses the pad can
// leave audio locked (no SFX, no music) for the whole session. One tap anywhere unlocks it.

export interface SoundPromptState {
    /** A gamepad button was pressed this session. */
    padUsed: boolean;
    /** Audio still needs a tap: no gesture yet, the SFX context is not running, or the music was blocked. */
    audioLocked: boolean;
    /** The player muted the game: they don't want sound, so never ask. */
    muted: boolean;
    /** The intro / pause menu is open. */
    introOpen: boolean;
    /** Gameplay input is unlocked (a cave is playable). */
    playing: boolean;
    /** The in-cave line has already been shown this page load (it shows once). */
    caveShown: boolean;
}

export interface SoundPromptDecision {
    /** Show the line next to Play on the intro (hidden otherwise). */
    intro: boolean;
    /** Start the in-cave line now (it fades by itself). */
    startCave: boolean;
    /** Fade the in-cave line out early (audio is unlocked, or the player muted). */
    hideCave: boolean;
}

export function decideSoundPrompt(s: SoundPromptState): SoundPromptDecision {
    const ask = s.padUsed && s.audioLocked && !s.muted;
    return {
        intro: ask && s.introOpen,
        startCave: ask && s.playing && !s.introOpen && !s.caveShown,
        hideCave: !ask,
    };
}
