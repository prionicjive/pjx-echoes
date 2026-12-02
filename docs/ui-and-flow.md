# UI & game flow

Intro screen, HUD, practice mode, skins and level transitions.
Linked from `CLAUDE.md`.

Session state lives in `core/GameFlow` (pure, tested); `World` owns one instance as `flow`.
Phases: `boot` → `playing` ⇄ `menu`; exit: `playing → exitPending → covering → covered → revealing → playing`.
Queries used below: `flow.isInputLocked()` (everything except `playing`), `flow.isPhysicsHeld()` (`boot` and `menu` only), `flow.acceptsGameplayEvents()` (`playing` only).

## Intro screen & boot flow

- `IntroOverlay` (DOM, z-index 1100, above `TransitionOverlay`'s 1000) is created in `Game.init` after the world is built.
- It sits over a dim scrim so the live cave previews the selected skin (ball/light/trail/bloom/CRT).
  The preview goes through the normal `SkinManager.setSkin` → `World.applySkin` path.
- While it is open the flow is in `boot` (or `menu`): input is locked and physics is held.
  - There is no `world.step()`, so sentries can't be consumed behind the menu.
  - Lights and particles still animate.
- The black `TransitionOverlay` cover fades out beneath the intro.
- There is no "DEPTH N" boot card: the Play button shows `Continue — Depth N` instead.
  Level-exit transitions still use the card.
- **Play** calls `onPlay` *synchronously inside the user gesture* → `AudioManager.enableMusic(fadeIn)` (required for iOS audio).
- Then `dismiss()`:
  - fades the intro onto the cave;
  - keeps `pointer-events: all` until the fade ends, so no tap leaks to the canvas;
  - then sets `pointer-events: none` and removes the element.
- Finally `World.startPlay()` runs `inputManager.clearState()` and `flow.startPlay()` (`boot`/`menu` → `playing`).
  Clearing drops the Space/tap that pressed Play, so it can't fire LIDAR or push the ball.
- Keys: Enter/Space start from anywhere except when the Mute button has focus (there they activate it).
  Arrow keys move between skin cards.
- `intro.css` is a real stylesheet (hover/focus/media queries), unlike `TransitionOverlay`'s inline styles.
  Per-skin colors are passed as CSS custom properties.
- Touch targets are ≥ 44px.
- Light colors change only via `Light.setColors()` (tweenables, per the GSAP rule).
- Sprite textures are pure white so `sprite.tint` is the true color: keep new skinnable textures white.

## HUD

- `HudOverlay` (DOM + `hud.css`, z-index 900) sits above the canvas, below `TransitionOverlay` (1000) and the intro (1100).
- It shows `DEPTH N` top-left and Mute + Title/Skins buttons top-right, padded by `env(safe-area-inset-*)`.
  Copy lives in `Config.Hud`.
- It owns no state:
  - `Game` shows/hides it from `World.onInputLockChanged` (an `Emitter` fed by `GameFlow`'s lock listener, which fires only when the lock flips).
  - It is visible only while input is unlocked, so never over the intro/transitions or at boot (this keeps `generate:og` clean).
  - `Game` refreshes the depth while it is hidden.
- The container is `pointer-events: none`; only the buttons accept input.
  They stop pointer/touch/key propagation and `blur()` after a click, so taps never reach canvas steering/swipe/double-tap LIDAR and Space/Enter never fire LIDAR.
- **Title button:** `Game.openTitle()` → `World.pauseForMenu()`:
  - calls `flow.pauseForMenu()` (`playing → menu`), then `inputManager.clearState()`;
  - is refused (returns `false`) in any other phase, so never during a transition or exit.
- Then `AudioManager.suspendMusic()` fades the music out and sets `musicAllowed = false` so nothing restarts it.
- Then a fresh `IntroOverlay(depth, onPlay, resume = true)` opens ("Resume — Depth N").
- Play runs the normal `handlePlay` → `enableMusic` → `dismiss` → `World.startPlay()`.
  The cave is never regenerated.
- Debug text sits at `Config.Hud.debugTextOffsetY` so it clears the HUD row.

## Skins & persistence

- `SkinsConfig` presets bundle `ballColor`, `lightStart/End`, `trailStart/End`, and `bloom`/`crt` looks.
- `SkinManager.instance` owns the active skin and a `SafeStorage`-backed save.
  - Fields: `activeSkinId`, `levelsCompleted`, `lastSeed`; key `pjx-echoes:save:v1`.
  - Storage failures fall back to memory silently.
  - Saved skin ids that no longer exist fall back to the default.
- `Player` reads the active skin at construction, so level resets keep the look.
- Live changes flow `SkinManager.setSkin` → `World.applySkin` → `Player.applySkin` + `PostFx.applySkin`.
- Skins are picked on the intro screen; **K** (`ActionBindings.cycleSkin`, temporary preview control) still cycles them in gameplay.
- **Skin color rule:** skins recolor only the player.
  - Keep each skin's ball / light start / trail start at roughly CIELAB ΔE ≥ 30 (or a clear hue gap) from every entity color.
    Entity colors: Torch gold, Anti pink/red, Sentry purple, Switch/Gate blue, Exit green/aqua.
  - The hue wheel is nearly full, so clear space is cool cyan, orange, and low-chroma near-whites.
  - Never change entity colors to make room for a skin.

## Practice mode (3-room tutorial)

- `PracticeConfig` (`Config.Practice`) defines three hand-crafted rooms as ASCII grids.
  - Legend: `#` wall, `.` floor, `P` spawn, `T` torch, `A` anti, `S` sentry, `s` switch, `G` gate, `E` exit.
  - Rows are equal width and the room is fully walled.
- `LevelBlueprint.buildPracticeBlueprint` (called by `World` and the tests) runs `LevelBlueprint.buildAsciiBlueprint`, which parses a room (via `AsciiRoom`) into the same `LevelSkeleton`.
  - It builds the same rounded cave contours as procgen; `World` then hands the blueprint to the shared `LevelFactory.create`.
  - The blueprint's seed is the label `practice-N` (never recorded as the last seed); the gate/switch colour is `Config.Practice.gateColorIndex` into ColorMath `distinctColors()`.
  - So physics/lighting/LIDAR/zoom/skins/map reveal are identical.
- `ExitGroup.switchPosition` is optional: Room 1's exit has no switch/gates; a room with gates needs `s`.
- The practice index lives in `GameFlow` (`flow.practiceIndex`, `null` = normal play); `World` reads it when building the level.
  - `flow.startPractice()` / `leavePractice()` are accepted only while the intro is open (`boot`/`menu`).
  - `World.startPractice()` / `leavePractice()` then rebuild the (frozen) cave behind the intro scrim through the lifecycle.
  - Completing a room advances the index at the covered swap (`flow.takeSwap()`).
  - After the last room `takeSwap` clears it and hands off to procedural play at the unchanged `DEPTH N`.
- **Practice never calls `recordLevelCompleted` or `setLastSeed`.**
  - Saved `levelsCompleted`/`lastSeed` are untouched.
  - Practice progress is not persisted (a reload returns to the intro).
- Per-room `sentryTarget` clamps the map-reveal target.
  - 0 in Rooms 1 & 2 hides the pips.
  - Room 3 has 4 Sentries for a target of 3.
- Transition cards come from `FlowLabels.transitionCard(flow.nextLevel(), depth)`.
  - Practice: `PRACTICE n / 3` plus an optional subtitle.
  - Hand-off: the normal `DEPTH N` card with `handoffSubtitle`.
  - `TransitionOverlay.show()` takes `{ title, subtitle? }` (no subtitle = rotating flavor).
- `HudOverlay.setLabel()` shows `PRACTICE n / 3`; `Game.hudLabel()` derives it.
- **Intro:** `IntroOverlay` takes `IntroOptions` (`resume`, `playLabel`, `secondary`).
  - The secondary pill beside Play is **Practice** on boot (`Game.handlePractice`).
  - It is **Skip practice** when re-opened mid-practice (`handleSkipPractice`).
  - There is none on a normal-play resume.
  - All three go through `Game.finishIntro()` (music enabled inside the gesture).
  - Enter/Space still means Play unless the secondary button has focus.
- **Room 1 LIDAR hint:** `PracticeHint` (bottom-center, `pointer-events: none`, safe-area padded; touch vs desktop copy via `(pointer: coarse)`).
  - It shows while Room 1 is playable and hides during locks.
  - It is retired for good by `World.onLidarFired` (the real pulse event) or on leaving Room 1.

## Level transitions

- `TransitionOverlay` is an HTML/CSS overlay: DOM, outside the canvas.
  - It survives level rebuilds, ignores bloom/CRT, and stays full-screen on resize via CSS.
  - It is created opaque in `Game.init` before the world as the boot cover, then fades out under the intro screen.
  - Timings/copy live in `Config.Transition`.
  - `hide()` sets `visibility: hidden` + `pointer-events: none` on completion.
  - `TransitionOverlay` and `IntroOverlay` run their timelines through an `AnimationSlot`: starting a new animation kills the in-flight one and still resolves its promise (nothing awaits forever), but skips its finishing step, so a superseded `hide()` / `dismiss()` never hides the overlay under a newer `show()`.
- Exit sequence (all phase changes go through `GameFlow`; a call from the wrong phase returns `false` and does nothing):
  1. `requestExit()` from the exit contact (inside `world.step()`): `playing → exitPending`.
     It returns `true` once per exit, so the level is recorded and the SFX played only then.
     Further exit contacts and Sentry pickups are ignored (`acceptsGameplayEvents()` is false).
  2. After `world.step()`, `TransitionDirector.afterPhysicsStep()` calls `beginExitTransition()`: `exitPending → covering`; music ducks and the overlay fades in with `FlowLabels.transitionCard`.
  3. The overlay is opaque: `coverComplete()`: `covering → covered`.
  4. Still inside `update()`, `takeSwap()`: `covered → revealing`.
     It advances practice, returns the level to build, and the director has `World` rebuild the level via `reset()` (that frame ends early).
  5. `TransitionDirector` holds, restores the music, fades out, runs `InputManager.clearState()`, then `revealComplete()`: `revealing → playing` unlocks input.
- Input is discarded (edge flags drained) for the whole sequence, because `isInputLocked()` is true outside `playing`.
- Depth shown is `levelsCompleted + 1`.
