# Audio

Howler-based audio. Only `src/audio/AudioManager.ts` imports Howler.

## API and assets

- Game code calls `AudioManager.instance.playSfx('lidar'|'bump'|'torch'|'sting'|'sentry'|'switch'|'exit')` (or `services.audio` from level code: the optional `stalkerHit` / `stalkerDeath`; a Stalker's touch plays `sting`; World plays the optional `lightOut` when the light goes out), `playBump(speed)`, `duckMusic()` (exit cards) / `silenceMusic()` (the light went out) / `restoreMusic()` and `toggleMute()`.
- Files are static assets in `public/audio/{sfx,music}/` (never bundled).
  Paths, volumes, throttles and ducking live in `AudioConfig` (`Config.Audio`).
- Keep `.mp3` FIRST in every `src` array: Howler picks the first codec the browser supports and does not fall back on a 404.
- SFX are Web Audio Howls (preloaded in `Game.init`).
  Music is one `html5: true` looping Howl, created lazily on the first gesture.
- The music (`main.mp3`, "Echoes (main theme)", B minor, 50 bpm, piano over a drone) is original: every sound in it is synthesized by `scripts/music/compose.py` (seeded, no samples), so the project owns it (licensing, #119). Re-render steps and the loop crossfade: `public/audio/music/README.txt`. Its key matches the SFX key; change both together.
- **Missing/undecodable files warn once per asset and become silent no-ops. Never throw or loop on audio failure.**

## Music gating, mute, unlock

- **Music is gated:** `startMusic()` is a no-op until `enableMusic(fadeInSeconds?)` is called (by Play on the intro).
  The intro/cosmetics screens are silent, while taps there still unlock audio/SFX.
- `onMuteChanged(cb)` lets UI (the intro mute button) stay in sync with the **M** key and persisted state.
- **M** (`ActionBindings.toggleMute`) mutes and works during transitions.
- Mute/master volume persist under `pjx-echoes:audio:v1`.
- Autoplay unlock:
  - `AudioManager` listens for `touchend`/`click`/`keydown` on `document`.
  - The listeners are registered *after* the SFX Howls exist, so Howler's own unlock handler (which fills its unlocked HTML5 audio pool) runs first.
  - `playSfx`/`startMusic` no-op until a real gesture.
  - Gamepad presses only `nudge()`, since browsers don't count them.
  - Only trusted events count: a pad confirm on the intro calls `.click()` on the control, a synthetic click that is no user activation.
- One-tap prompt for pad players (#158): WebKit never counts a pad press as a user activation, so a pad-only player can leave audio locked: no SFX and no music (seen on the iPad 7th gen, iPadOS 18.7.12). Confirmed fixed on that iPad, 2026-12-09. `SoundPrompt` (DOM, polled from `Game.update`) shows `Config.Audio.soundPrompt.text` ("Tap once to turn on sound", owner-approved):
  - next to Play on the intro (`IntroOverlay.setSoundPrompt`), while a pad has been used and audio is locked;
  - once per page load in the cave, if play starts locked: a line that fades in, holds and fades out by itself, or fades early once a tap unlocks audio.
  - When: the pure `decideSoundPrompt` (`SoundPromptRule`): a pad press this session (`AudioManager.wasPadUsed()`), audio locked (`AudioManager.needsTap()`: no gesture yet, the SFX context not running, or music that should play was blocked) and not muted. Touch, mouse and keyboard players never see it (their first press unlocks audio).
- Keeping the SFX context running (#159; music is HTML5, SFX are Web Audio, so music can play while every SFX is silent; confirmed fixed on the iPad, 2026-12-09):
  - The gesture listeners stay for the page's lifetime (capture phase, two state reads when all is well). Any tap, click or key resumes the context when it is not `running`: iOS can leave it `suspended` or `interrupted` after an app switch, and refuses a resume outside a gesture.
  - `Howler.autoSuspend` is off: Howler would suspend an idle context after 30 s and resume it on the next play, outside a gesture.
  - Becoming visible and every `playSfx` also try a resume (one request in flight at a time; a gesture always asks).
  - The `?debug` audio line ends with `SFX ctx: running|suspended|interrupted`, plus `(tap resumes N)` once a gesture had to resume it.

## Wiring

- Wiring stays out of entities.
  - LIDAR: `LidarManager.onFired` (set in `World`, fires only when a pulse really starts).
  - Pickups/switch/bump: `CollisionDispatcher`.
  - Exit SFX: `World` (exit contact). Ducking / restore around the transition: `TransitionDirector`.
- Wall bumps use `|v · contact normal|` at begin-contact (pre-solve velocity), plus `bumpMinImpactSpeed` and a per-sound `minIntervalMs`.
- The `?debug` overlay's state block shows audio/music state, the SFX context state and any missing SFX (`AudioManager.getDebugLine()`).
