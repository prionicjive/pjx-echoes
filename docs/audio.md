# Audio

Howler-based audio. Only `src/audio/AudioManager.ts` imports Howler.

## API and assets

- Game code calls `AudioManager.instance.playSfx('lidar'|'bump'|'torch'|'sting'|'sentry'|'switch'|'exit')` (or `services.audio` from level code: the optional `stalkerHit` / `stalkerDeath`; a Stalker's touch plays `sting`; World plays the optional `lightOut` when the light goes out), `playBump(speed)`, `duckMusic()` (exit cards) / `silenceMusic()` (the light went out) / `restoreMusic()` and `toggleMute()`.
- **Synth voices (#211).** A sound whose `AudioConfig.voices` entry is a family (`sonar`, `crystal`, `analog`; the owner picked Sonar for all, 2026-12-12) is rendered at boot by `renderSynthSfx()` (`SfxSynth`: the event's `GESTURES` entry, voiced by the family, in `AudioConfig.key`) and plays as a Web Audio buffer through Howler's master gain, so mute and master volume apply and `rate` still pitches the Sentry climb. Changing the key or a family is a config edit, with no files to bake. Its file (where one ships) is a fallback: it plays until the render is ready or if rendering fails, and a missing file for a synth voice is expected (no warning). The `?debug` audio line shows `Synth: N/M`.
- Files are static assets in `public/audio/{sfx,music}/` (never bundled).
  Paths, volumes, throttles and ducking live in `AudioConfig` (`Config.Audio`).
- Keep `.mp3` FIRST in every `src` array: Howler picks the first codec the browser supports and does not fall back on a 404.
- SFX are Web Audio Howls (preloaded in `Game.init`).
  Music is one `html5: true` looping Howl, created lazily on the first gesture.
- The music (`main.mp3`) is the original F minor track, which is not royalty-free (licensing, #119). The owner restored it on 2026-12-12 over the original B minor theme from #215 until a better track is chosen; that theme is still re-renderable from `scripts/music/compose.py` (`python3 scripts/music/compose.py /tmp/theme.wav --seed 7`, then encode to mp3 at -1.6 dB, as in #215). Its key (F minor) is the SFX key (`AudioConfig.key`). Its silent tail is trimmed (#252: the file ended in about 15 s of fade and silence, which the loop played as the music cutting out; now 4:26 with a 2.5 s fade), and `restoreMusic()` restarts a stream that stopped behind a transition card.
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

## Sound audition (`/audio.html`, #211)

A dev tool (separate Vite entry `src/audioAudition/`, outside the game bundle and its offline cache) for choosing the game's sounds by ear.

- One row per SFX key. Each row has the shipped file (**Current**), the file moved into the chosen key (**Current, in key**, pitched files only) and three synthesized families: **Sonar** (sine pings, a big dark cave, echoes), **Crystal** (glassy FM bells) and **Analog** (pulse + triangle through a closing filter, a little crunch, a tight room). Keys with no file today (`mapReveal`, `stalkerHit`, `stalkerDeath`, `lightOut`) get the families only; the map reveal's Current is the synthesized chime the game plays now.
- **The key is a setting.** `AudioConfig.key` is the game's key (owner, 2026-12-12: F minor, to match the music; B minor before). Every new sound is written in scale tones, not note names (pure `MusicKey`: root, third, fifth, colour, sixth / seventh, and the relative major's root, all inside the key's pentatonic), so changing the key moves the whole set; the page's key picker tries any of the 24 keys without editing the config, and **Game key** goes back to it. A harm sound may add one note marked `clash`, shifted off its tone on purpose; tests hold both rules in all 24 keys. The Sentry is rooted on the relative major's root, so its major pentatonic pickup climb (`sentryPickupRate()`) stays in key in every mode. Retuned files move to the nearest key tone (LIDAR to the fifth, Sentry to the relative major root, switch and exit to the root).
- **The music does not follow.** The track is a recording in one key: the original F minor track (restored 2026-12-12 after #215's B minor theme), and the SFX key moved to F minor with it. If the key changes, the track must be replaced or re-pitched too, and the page's `MUSIC_BEDS` entry updated with its key; the key line warns when the bed and the key differ.
- **One idea per event, one timbre per family.** `GESTURES` (pure data, `src/audio/SfxGestures.ts`) gives each event its tones and noise layers; a family only decides how a note is voiced and how big the cave is. Picking one family for every key gives a matched set by construction.
- Candidates render with an `OfflineAudioContext` (seeded noise and reverb, so a render is the same on every machine), peak-matched, and play at the game's volume for that key. **Good run** / **Bad run** play a sequence of game events with the current picks (the Sentry pickups at the rates `sentryPickupRate()` gives). Picks, notes and the page's key persist in localStorage (`pjx-echoes:audition:v1`, `pjx-echoes:audition-key:v1`) and **Copy picks** puts them on the clipboard as text, with the key. ⬇ downloads a candidate as 16-bit WAV.
- The owner's picks go into `AudioConfig.voices` (see Synth voices above): the page and the game render through the same `SfxSynth`, so what was auditioned is what plays.
