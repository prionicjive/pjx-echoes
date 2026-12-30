# UI & game flow

Intro screen, HUD, tutorial mode, the skin (one loadout) and level transitions.
Linked from `CLAUDE.md`.

Session state lives in `core/GameFlow` (pure, tested); `World` owns one instance as `flow`.
Phases: `boot` → `playing` ⇄ `menu`; exit: `playing → exitPending → covering → covered → revealing → playing`; light out (restart): `playing → deathPending → covering → covered → revealing → playing`. `flow.transitionKind` (`'exit'` or `'restart'`, null at rest) says which one is running.
Queries used below: `flow.isInputLocked()` (everything except `playing`), `flow.isPhysicsHeld()` (`boot` and `menu` only), `flow.acceptsGameplayEvents()` (`playing` only), `flow.acceptsPickups()` (`playing` and `revealing`).

## Intro screen & boot flow

- `IntroOverlay` (DOM, z-index 1100, above `TransitionOverlay`'s 1000) is created in `Game.init` after the world is built.
- It sits over a dim scrim so the live cave shows behind it. Title, tagline, Play (+ the secondary pill), Modes top-left and Mute top-right: there is no skin picker since #178 (Cool Cyan is the one loadout; see **Skins & persistence**).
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
- **Keyboard / gamepad navigation:** a virtual cursor walks every control (Play, the secondary pill, Modes, Mute).
  - Arrows / WASD / D-pad / Left Stick move it by geometry (`moveFocus` in `input/MenuNav`), so it follows the layout however the actions wrap (Play and the pill stack on portrait phones). There is no wrap at row ends.
  - Enter / Space / A press the highlighted control.
  - Esc / B resume a mid-cave menu and are a no-op on the boot screen. Start acts as Play in both. All of this goes through `decideIntroAction`, and once an action was taken everything is ignored (first press wins).
  - Keys reach `IntroOverlay` through its own window listener (the OS key-repeat repeats moves; Enter / Space / Esc need a fresh press, so a held Esc that opened the menu can't close it).
    The gamepad arrives as `MenuIntent`s from `World.pollMenuInput` → `World.onMenuIntent` → `IntroOverlay.handleIntent`.
  - **Focus ring:** `intro.css` draws a neon ring (an outline in the control's own color) for Tab focus and for the cursor.
    The cursor ring is hidden until the first keyboard / gamepad move and hidden again, with the cursor back on Play, by any pointer press. Boot never focuses a control (a programmatic focus would match `:focus-visible` and put a ring in the OG image).
    Hover never moves the cursor, so mouse and touch behave as before.
- **Modes drawer** (`ModesDrawer`, boot and pause): a top-left **Modes** pill mirrors Mute (icon-only circle on narrow / short screens, safe-area padded, ≥ 44px). Its aria-label names the modes that are on; an accent dot marks any switch changed from its default (Sentry Echoes starts on, so "any on" would always light it).
  - The drawer is a bottom sheet on portrait phones and a right side sheet on wide or landscape screens (`Config.Intro.modes.sideSheetQuery`). It slides in with GSAP, or only fades under reduced motion, and has a near-clear backdrop and a Close button.
  - While the drawer is open the scrim lightens and the intro content dims (`--dim`), so the live cave previews the mode.
  - Rows come from `Config.Intro.modes` (`rows`). Each is a `role=switch` button bound to `ModeSettings` (`isOn` / `set`): a click persists the flag at once, and `World`'s existing `onChange` → `MaskingSystem` path updates the cave. `IntroOverlay` re-renders the switches and the dot on every `onChange`, so the `?debug` Masked button stays in sync (and that button follows the drawer the same way).
  - A **Controls** section follows the mode rows (#142): **Gamepad Thrust** and **Mouse Follow**, bound to `ControlSettings` (`Config.Intro.modes.controlRows`; rendering-and-input.md). They never light the Modes dot.
  - Rows today: **Full Sight** (`unmasked`: opt out of masked play, the default since #139), **Wander Mode** (`wander`: no Stalkers, no light fade; gameplay-systems.md) and **Sentry Echoes** (on by default).
  - To add a modifier, add a `ModeSettingsData` boolean and one row. The drawer needs no code change.
  - **Focus trap:** while the drawer is open, `IntroOverlay`'s cursor scope (`navItems`) is only the drawer's switches and Close, and the rest of the intro is `inert`. Tab / Shift+Tab wrap inside that scope (pure `tabStep` in `input/MenuNav`), so focus can't leave for the browser UI.
    - `decideIntroAction` with `drawerOpen` maps Esc / B / Start to `closeDrawer`, never `play`, so the intro stays open and nothing resumes. Focus returns to the Modes button with its ring.
    - A keyboard or gamepad open puts the ring on the first switch. A pointer open focuses the panel itself, with no ring, and the first Enter / Space / A there only reveals the ring (it never flips a mode unseen).
    - A pointer press inside the drawer parks the hidden cursor on the drawer's first control (never outside the scope). A pointer close (backdrop, ✕) hides the cursor as any pointer press does, but focus still returns to the Modes button (no ring), so Tab and assistive tech continue from the opener.
  - Rotating or resizing across `sideSheetQuery` swaps the sheet in place. A slide still in flight is cut short at its end state (open, or closed and hidden), so it never finishes along the old axis.
  - `dismiss()` tears it down (`ModesDrawer.destroy()` cancels its animation and media listener; the `onChange` subscription is dropped). Every intro builds a fresh drawer. Play / Resume can't fire while the drawer is open.
- `intro.css` is a real stylesheet (hover/focus/media queries), unlike `TransitionOverlay`'s inline styles.
  The accent (title glow, Play ring) is the active skin's `lightStart`, passed as the `--accent` custom property.
- Touch targets are ≥ 44px.
- Light colors change only via `Light.setColors()` (tweenables, per the GSAP rule).
- Sprite textures are pure white so `sprite.tint` is the true color: keep new skinnable textures white.

## UI font candidates (`/type.html`, #189)

Choosing a UI face for the intro, pause menu and UI, in two styles: Quadrata (Roman square capitals, the flared Friz Quadrata feel) and technical 80s film-corporation faces (Eurostile-like extended sans). Today every overlay uses `TransitionConfig.fontFamily` (Jersey 10).

- **Candidates:** `UI_FONT_CANDIDATES` (`src/config/UiFontCandidates.ts`, pure): twenty Google Fonts faces (ten per style), all SIL OFL 1.1, as Latin-subset woff2 with their licence text in `public/assets/fonts/candidates/` (outside the offline cache). Preview only: the pick ships as the unmodified TTF from github.com/google/fonts (a subset is a Modified Version, which may not keep a Reserved Font Name) and goes into the #119 licensing audit.
- **Type specimen** (`/type.html`, separate Vite entry `src/typeSpecimen/`, outside the game bundle): every candidate on scaled mock-ups of the intro, pause menu, depth and light-out cards, Modes drawer and HUD (container units, following intro.css), titles only or all UI, with licence, designer and a star to mark picks (Copy picks).
- **In the real game:** `?debug&font=<id>&fontScope=all|title` (parsed by `DebugFlags` into `uiFont` / `uiFontScope`); `dev/UiFontPreview` injects one stylesheet overriding the overlays' family (`applyUiFontPreview`), and the `?debug` Type group's Font / Font on buttons change it live. The debug panel sits under the intro, so with `?font=` in the URL (every "Open in game" link) a font + scope picker is pinned top-center above every overlay. On the specimen page "Use this font" marks the one pick (stars are the shortlist) and Copy picks copies both. Normal play never loads the candidates.

**Font browser (the second tab of `/type.html`).** Search any Google Font (plus the other open-licensed families in Fontsource's list, `api.fontsource.org/v1/fonts`, parsed by the pure `parseFontsourceCatalog`), or add one by name or from a font file (`addLocalFont`: read in the tab, never uploaded), and give it the Title role (ECHOES, DEPTH N, the Modes heading), the Text role (taglines, buttons, rows, quotes, hints) or both. The right side draws the real copy at the real proportions on the intro, pause menu, Modes drawer, depth card, light-out card and HUD (`mockFrame`, one title font and one text font). Samples load their file only when scrolled into view (`loadCatalogFont`: Google's CSS API, or Fontsource's CDN for non-Google families). Without network the list falls back to the 20-font shortlist and the add-by-name box still works. In the real game, `?debug&gtitle=<Family>&gfont=<Family>` (`DebugFlags.googleTitleFont` / `googleFont`, names cleaned by `parseFamilyParam`) loads the fonts from Google through `applyGoogleFontPreview`, and the top font bar (shown with `?font=`, `gfont=` or `gtitle=`) has a box for each role. A font that only this page has (a file, a non-Google family) is left out of the game link.

## HUD

- `HudOverlay` (DOM + `hud.css`, z-index 900) sits above the canvas, below `TransitionOverlay` (1000) and the intro (1100).
- It shows only the Mute and Title buttons, top-right (#136: no depth label and no Sentry pips in play; the depth or tutorial room reads on the pause screen's `Resume — Depth N` / `Resume — Tutorial n / 3` button), padded by `env(safe-area-inset-*)`. There is no health meter: the player's light is the readout (light as health, gameplay-systems.md).
  Copy lives in `Config.Hud`.
- It owns no state:
  - `Game` shows/hides it from `World.onInputLockChanged` (an `Emitter` fed by `GameFlow`'s lock listener, which fires only when the lock flips).
  - It is visible only while input is unlocked, so never over the intro/transitions or at boot (this keeps `generate:og` clean).
  - `Game` refreshes the depth while it is hidden.
- The container is `pointer-events: none`; only the buttons accept input.
  They stop pointer/touch/key propagation and `blur()` after a click, so taps never reach canvas steering/swipe/double-tap LIDAR and Space/Enter never fire LIDAR.
- **Pause shortcut:** Esc / gamepad Start (`ActionBindings.pause`, edge only) during `playing` makes `World` emit `onPauseRequested`; `Game` runs the same `openTitle()` path as the Title button.
  It sits after the input-lock guard in `World.updateFromInput`, so it does nothing during an exit or transition (`flow.pauseForMenu()` refuses those too), and that frame does nothing else.
  `HudOverlay` buttons let Escape through even when they have Tab focus.
- **Title button:** `Game.openTitle()` → `World.pauseForMenu()`:
  - calls `flow.pauseForMenu()` (`playing → menu`), then `inputManager.clearState()`;
  - is refused (returns `false`) in any other phase, so never during a transition or exit.
- Then `AudioManager.suspendMusic()` fades the music out and sets `musicAllowed = false` so nothing restarts it.
- Then a fresh `IntroOverlay(depth, onPlay, resume = true)` opens ("Resume — Depth N").
- **Cave links (#145):** the `?debug` panel's `Cave link` button (Panel group, docs/performance.md) copies `<page>?seed=<seed>&depth=<N>` for the live procedural cave (pure `buildCaveLink`: the page address without its query, so `?debug` is not passed on; "No cave link" in tutorial rooms). Opening one needs no `?debug`: `parseCaveLink` (`World` → `GameFlow`'s one-shot seed and depth overrides) builds the first procedural cave at that seed and depth on any device. The depth counts outside `?debug` only beside a seed (a bare `?depth=` stays `?debug`-only, `DebugFlags`). Nothing is saved on opening; finishing the shared cave counts as a cave completed, like any exit, and the rest of the visit goes on from the linked depth (6, then 7; `GameFlow.linkedNextDepth`, never saved). Three more params set up the visit without `?debug`, each optional (`parseVisitParams`): `skip=tutorial` (no required first run; the tutorial is not marked done), `wander=1` (Wander Mode) and `sight=full` (Full Sight), so `?seed=X&depth=6&skip=tutorial&wander=1&sight=full` opens that cave ready to play. The two modes lie over the saved ones in `ModeSettings`: the drawer shows them on, and only a switch the player flips is saved. The Cave link button does not add them. The pause screen has no link button (owner, 2026-12-12: debug panel only). The playtest page's Play link opens `?debug=hidden` (`DebugFlags.panel`): the panel starts as its Show pill, so testers see the plain game (v0.7.0 playtest: the open panel got in the way).
- Resume (Play, Esc, B or Start) runs the normal `handlePlay` → `enableMusic` → `dismiss` → `World.startPlay()`.
  The cave is never regenerated.

## Skins & persistence

- `SkinsConfig` presets bundle `ballColor`, `lightStart/End`, `trailStart/End`, and `bloom`/`crt` looks.
- `SkinManager.instance` owns the active skin and a `SafeStorage`-backed save: `activeSkinId`, key `pjx-echoes:save:v1`.
- Run progress is the pure `SaveProgress` (`World.saveProgress`; ARCH-6, #155): `levelsCompleted`, `lastSeed`, key `pjx-echoes:progress:v1`. A device without that key migrates once from the old combined save (`SafeStorage`'s `legacyKey`); the intro's Continue label reads it through `IntroOptions.hasProgress`.
  - Storage failures fall back to memory silently.
  - Saved skin ids that no longer exist fall back to the default.
- `Player` reads the active skin at construction, so level resets keep the look.
- Live changes flow `SkinManager.setSkin` → `World.applySkin` → `Player.applySkin` + `PostFx.applySkin`. Nothing calls `setSkin` today: the path stays for the customization screen (#179).
- **One loadout (#178):** `SkinsConfig.presets` holds Cool Cyan only; the intro skin picker and the K preview key are gone (Ember, Retro Neon CRT, Ghost and High-Bloom Solar are in git history). A save naming any other skin loads as Cool Cyan (`sanitizeSave`, `SkinManager.test.ts`); its depth and seed carry over through the `SaveProgress` migration.
- **Skin color rule:** skins recolor only the player.
  - Keep each skin's ball / light start / trail start at roughly CIELAB ΔE ≥ 30 (or a clear hue gap) from every entity color.
    Entity colors: Torch gold, Sentry purple, Switch/Gate blue, Exit green/aqua, Stalker crimson.
  - Clear space: cool cyan, orange, hot pink (between Stalker crimson and Sentry purple; e.g. `0xff3399` is ΔE 47 from crimson) and low-chroma near-whites. Pure red is the Stalker's.
  - Never change entity colors to make room for a skin.

## Tutorial mode (5-room tutorial)

- `TutorialConfig` (`Config.Tutorial`) defines five hand-crafted rooms as ASCII grids, one lesson each (#256, v0.7.0 playtest): 1 light and torches (no Sentries; the light starts dim, `startLight` 2.8 m, so the color drain shows and the torches visibly grow it back), 2 Sentries (all five map the room and show the hidden exit), 3 switch and gate, 4 a Stalker (pulse to fight), 5 everything together, with the real light fade (`fades`) and a Stalker by the switch.
  - Legend: `#` wall, `.` floor, `P` spawn, `T` torch, `S` sentry, `K` stalker, `s` switch, `G` gate, `E` exit.
  - Rows are equal width and the room is fully walled.
- `LevelBlueprint.buildTutorialBlueprint` (called by `World` and the tests) runs `LevelBlueprint.buildAsciiBlueprint`, which parses a room (via `AsciiRoom`) into the same `LevelSkeleton`.
  - It builds the same rounded cave contours as procgen; `World` then hands the blueprint to the shared `LevelFactory.create`.
  - The blueprint's seed is the label `tutorial-N` (never recorded as the last seed); the gate/switch color is `Config.Tutorial.gateColorIndex` into ColorMath `distinctColors()`.
  - So physics/lighting/LIDAR/zoom/skins/map reveal are identical.
- `ExitGroup.switchPosition` is optional: Room 1's exit has no switch/gates; a room with gates needs `s`.
- The tutorial index lives in `GameFlow` (`flow.tutorialIndex`, `null` = normal play); `World` reads it when building the level.
  - `flow.startTutorial()` / `leaveTutorial()` are accepted only while the intro is open (`boot`/`menu`).
  - `World.startTutorial()` / `leaveTutorial()` then rebuild the (frozen) cave behind the intro scrim through the lifecycle.
  - Completing a room advances the index at the covered swap (`flow.takeSwap()`).
  - After the last room `takeSwap` clears it and hands off to procedural play at the unchanged `DEPTH N`.
- **Tutorial never calls `recordLevelCompleted` or `setLastSeed`.**
  - Saved `levelsCompleted`/`lastSeed` are untouched.
  - Tutorial progress is not persisted (a reload returns to the intro).
- Per-room `revealsMap`: Rooms 2 and 5 reveal the map once all their Sentries are caught (#136); the others have none.
- Per-room `startLight` (`Player.startDim` → `PlayerHealth.dimTo`) and `fades` (`CaveSession.lightFadeRate`: the real `Config.Player.lightFade.perSecond`, none in Wander Mode; the other rooms use `tutorialPerSecond`, 0).
- Transition cards come from `FlowLabels.transitionCard(flow.nextLevel(), depth, quote)`.
  - Going deeper: `DEPTH N` over a positive aphorism (`public/text/positive-aphorisms.txt`, `Config.Transition.exit`; the same `AphorismDeck` no-repeat rule and fallback as the light-out card).
  - Tutorial: `TUTORIAL n / 5` over the room's subtitle (a positive aphorism if it has none).
  - Hand-off: the normal `DEPTH N` card with `handoffSubtitle`.
  - `TransitionOverlay.show()` takes `{ title, subtitle?, quote? }`.
- The pause screen's Play button reads `Resume — Tutorial n / 5` (`Config.Intro.resumeTutorialLabel`).
- **Intro:** `IntroOverlay` takes `IntroOptions` (`resume`, `playLabel`, `secondary`).
  - The secondary pill beside Play is **Tutorial** on boot (`Game.handleTutorial`).
  - It is **Skip tutorial** when re-opened mid-tutorial (`handleSkipTutorial`).
  - There is none on a normal-play resume.
  - All three go through `Game.finishIntro()` (music enabled inside the gesture).
  - Enter/Space still means Play unless the secondary button has focus.
- **One-tap sound prompt (gamepad only):** `SoundPrompt` asks a pad player whose audio is still locked for one tap, next to Play and once in the cave (stacked above the pulse prompt); see [audio](audio.md).
- **Pulse prompt (#256):** `PulsePrompt` (bottom-center, `pointer-events: none`, safe-area padded) says how to pulse with the device in use: `InputManager.inputDevice()` (the last of keyboard / mouse, touch or pad pressed; a coarse pointer means touch before any) and `padFamily()` (pure `padFamilyOf`: Xbox A, PlayStation ✕, Nintendo B; the thrust scheme names the bumper), worded by pure `pulsePromptText` from `OnboardingConfig.pulsePrompt`. It changes the moment the player switches devices, shows in every teaching style and any cave after `showDelay` seconds of play, hides during locks, and is retired for good by the first real pulse (`LidarManager.onFired`).

## Onboarding (#256)

How the game explains itself, in three styles (brief is the default, owner pick 2026-12-18: `OnboardingConfig.defaultStyle` without `?debug`; `?debug&teach=quiet|brief|guided` or the `?debug` Teach button):

- **quiet:** no words beyond the pulse prompt and the tutorial room cards (each room's `subtitle`): the rooms alone teach.
- **brief:** a one-line name tag the first time each thing (Torch, Sentry, Switch, Gate, Stalker, Exit) is in the player's light and in sight, pinned under it; and one line under the player at a few moments: the light first low (below 3.2 m, where the color drains), the first sting, the first LIDAR hit on a Stalker, the Sentry map reveal, and the first room whose light fades (Room 5).
- The tags, lines and notes speak only in the tutorial rooms (owner, 2026-12-18: the tutorial stuff belongs to the tutorial); procedural caves stay silent. The pulse prompt is separate and shows anywhere until the first pulse.
- **guided:** brief, plus a second, longer line on each tag and moment, and a short note at the top as each tutorial room starts (`roomNotes`; a note's `covers` silences the moment lines it already says).

Pieces: pure `CoachRules` (what to say and when; each tip once, keyed `tag:Torch`, `moment:sting`, `note:2`), the DOM `Coach` (`coach.css`; under the transition and intro overlays, hidden while the game is paused; one tag, one line and one note at a time, the others queue), fed a `CoachView` by `World.update` every frame (`Level.stalkerHitsLanded`, `Player.stingsTaken`, `GameFlow.sentriesCollectedCount`, `CaveSession.fades`). Tips already shown are saved per device in `OnboardingProgress` (`pjx-echoes:onboarding:v1`, with `tutorialDone`); under `?debug` they are kept in memory only, so every reload teaches again.

**Required tutorial on a first run:** with `OnboardingConfig.requireTutorialFirst` (on, owner pick 2026-12-18), a player with no cave completed who never finished the tutorial rooms sees **Begin** (`beginLabel`) instead of Play and Tutorial; it leads into Room 1, and the pause screen has no Skip tutorial until the last room's exit (`World.tutorialRequired()`, pure `tutorialRequired`). Under `?debug` it is never required, so a debug link opens its cave; `?debug&firstrun` (the `?debug` First run button) plays as a brand-new player whatever is saved, until tutorial is finished in that session.

## Level transitions

- **Skippable hold:** a card's hold (exit or light-out) ends early on a tap / click on the card (`TransitionOverlay.onTap`) or Space, Esc, gamepad A / Y / RB / Start in either pad scheme (World's locked-input branch: `PlayerActions.skipCard` → `TransitionDirector.skipHold()`), but not in its first `Config.Transition.skipAfterSeconds` (0.35 s, pure `HoldGate.canSkipHold`). Presses outside a hold do nothing; the fades are never cut. `InputManager.clearState()` on reveal keeps the skipping press from firing LIDAR.
- `TransitionOverlay` is an HTML/CSS overlay: DOM, outside the canvas.
  - It survives level rebuilds, ignores bloom/CRT, and stays full-screen on resize via CSS.
  - It is created opaque in `Game.init` before the world as the boot cover, then fades out under the intro screen.
  - Timings/copy live in `Config.Transition`.
  - `hide()` sets `visibility: hidden` + `pointer-events: none` on completion.
  - `TransitionOverlay` and `IntroOverlay` run their timelines through an `AnimationSlot`: starting a new animation kills the in-flight one and still resolves its promise (nothing awaits forever), but skips its finishing step, so a superseded `hide()` / `dismiss()` never hides the overlay under a newer `show()`.
- Exit sequence (all phase changes go through `GameFlow`; a call from the wrong phase returns `false` and does nothing):
  1. `requestExit()` from the exit contact (inside `world.step()`): `playing → exitPending`.
     It returns `true` once per exit, so the level is recorded and the SFX played only then.
     Further exit contacts and Sentry pickups in the old cave are ignored (`acceptsPickups()` is false until `revealing`).
  2. After `world.step()`, `TransitionDirector.afterPhysicsStep()` calls `beginTransition()`: `exitPending → covering`; music ducks and the overlay fades in with `FlowLabels.transitionCard`.
  3. The overlay is opaque: `coverComplete()`: `covering → covered`.
  4. Still inside `update()`, `takeSwap()`: `covered → revealing`.
     It advances tutorial, returns the level to build, and the director has `World` rebuild the level via `reset()` (that frame ends early).
  5. `TransitionDirector` holds, restores the music, fades out, runs `InputManager.clearState()`, then `revealComplete()`: `revealing → playing` unlocks input.
- Light-out restart (the player's light went out; gameplay-systems.md):
  1. After the physics steps, `CaveSession.checkLightOut()` calls `requestDeath(cave)`: `playing → deathPending` (refused anywhere else, so an exit taken in the same frame wins). The `lightOut` SFX plays once.
  2. `beginTransition()`: `deathPending → covering`; the music falls silent (`AudioManager.silenceMusic()`, so the optional `lightOut` rings alone; `restoreMusic()` brings it back as the cave fades in) and the overlay fades in with `FlowLabels.restartCard` (no title: a line from the negative aphorisms, in smaller type, over a quiet `DEPTH N` or `TUTORIAL n / 3`) over `Config.Transition.death.fadeInDuration`, slower than an exit's, so the light visibly goes out first.
  3. `coverComplete()`, then `takeSwap()` returns the current level: a tutorial room keeps its index; a procedural cave's seed and depth are re-armed as the one-shot overrides, so `CaveSession.build()` rebuilds it exactly. Nothing is recorded (`recordLevelCompleted` is for exits only).
  4. The card holds `Config.Transition.death.holdDuration`, then reveals the fresh cave (light 7 m again, Sentry count, pickups, Stalkers and LIDAR map all reset).
- Input is discarded (edge flags drained) for the whole sequence, because `isInputLocked()` is true outside `playing`.
- Depth shown on an exit card is `levelsCompleted + 1`; the restart card shows the cave's own depth (`World.getDepth()`, so a `?debug&depth=` cave keeps its number).
