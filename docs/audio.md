# Audio

Howler-based audio. Only `src/audio/AudioManager.ts` imports Howler.

## API and assets

- Game code calls `AudioManager.instance.playSfx('lidar'|'bump'|'torch'|'sting'|'sentry'|'switch'|'exit')` (or `services.audio` from level code: the optional `stalkerHit` / `stalkerDeath`; a Stalker's touch plays `sting`; World plays the optional `lightOut` when the light goes out), `playBump(speed)`, `duckMusic()` (exit cards) / `silenceMusic()` (the light went out) / `restoreMusic()` and `toggleMute()`.
- Files are static assets in `public/audio/{sfx,music}/` (never bundled).
  Paths, volumes, throttles and ducking live in `AudioConfig` (`Config.Audio`).
- Keep `.mp3` FIRST in every `src` array: Howler picks the first codec the browser supports and does not fall back on a 404.
- SFX are Web Audio Howls (preloaded in `Game.init`).
  Music is one `html5: true` looping Howl, created lazily on the first gesture.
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

## Wiring

- Wiring stays out of entities.
  - LIDAR: `LidarManager.onFired` (set in `World`, fires only when a pulse really starts).
  - Pickups/switch/bump: `CollisionDispatcher`.
  - Exit SFX: `World` (exit contact). Ducking / restore around the transition: `TransitionDirector`.
- Wall bumps use `|v · contact normal|` at begin-contact (pre-solve velocity), plus `bumpMinImpactSpeed` and a per-sound `minIntervalMs`.
- The `?debug` overlay's state block shows audio/music state and any missing SFX (`AudioManager.getDebugLine()`).
