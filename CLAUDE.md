# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

2D exploration game built with TypeScript, PIXI.js v8, and Planck.js. Player navigates procedurally generated cave mazes using dynamic raycasted lighting, physics-based movement, and collectible-driven progression. Live at https://pjx-echoes.vercel.app/

## Tech Stack

**Runtime:** pixi.js ^8.9.1, planck ^1.3.0, gsap ^3.12.7, pixi-filters ^6.1.2, seedrandom ^3.0.5
**Dev:** TypeScript ~5.7.2, Vite ^6.3.1

## Commands

```
npm run dev      # Vite dev server (http://localhost:5173)
npm run build    # tsc && vite build
npm run preview  # Preview production build
npm run generate:og  # Regenerate public/og-image.png (needs `npm run build` first + one-time `npx playwright-core install chromium`)
```

No test runner is configured.

**URL params:** `?seed=<string>` forces the seed of the *first* level of the session (later levels are random). Used by the OG screenshot; harmless otherwise.

## File Structure

```
src/
├── main.ts                         # Entry point → Game.init()
├── config/
│   ├── Config.ts                   # Barrel re-export: assembles domain configs + entity type constants
│   ├── CameraConfig.ts             # Camera lerp and dead-zone settings
│   ├── DebugConfig.ts              # Debug flags (mutated at runtime by DebugOverlay)
│   ├── FiltersConfig.ts            # Bloom and CRT post-processing baseline (bloom quality/resolution fixed here)
│   ├── AudioConfig.ts              # SFX/music file paths, per-sound volume + throttle, ducking, bump threshold
│   ├── SkinsConfig.ts              # Cosmetic skin presets (ball/light/trail colors + bloom/CRT look + picker `vibe` label)
│   ├── IntroConfig.ts              # Intro screen copy, timings, scrim alpha
│   ├── PracticeConfig.ts           # Hand-crafted practice rooms (ASCII grids) + practice copy / Room 1 LIDAR hint
│   ├── MaskConfig.ts               # Player-view mask fill settings
│   ├── GameFeelConfig.ts           # Durations/intensities for gate + pickup juice (torch pulse, anti shake/flicker)
│   ├── MovementConfig.ts           # Movement forces, impulse, gesture/swipe params
│   ├── PhysicsConfig.ts            # Planck.js collision bitmasks, body damping/restitution
│   ├── SpritesheetConfig.ts        # Asset paths and texture name constants
│   ├── EntitiesConfig.ts           # Per-entity presets (sprite, body, light, particle)
│   ├── LightsConfig.ts             # Per-light-type config (radius, alpha, colors, flicker)
│   ├── LidarConfig.ts              # LIDAR pulse config (expansion, rays, glow, cooldown)
│   ├── ParticleEffectsConfig.ts    # Per-effect config with variance system
│   └── ProcGenLevelsConfig.ts      # Level gen presets ("Standard", "Simple") + DepthScalingConfig (depth ramp, light cap)
├── core/
│   ├── Game.ts                     # PIXI app init, asset loading, resize, ticker
│   ├── World.ts                    # Orchestrator: physics step, level lifecycle, game loop
│   ├── CameraManager.ts            # Dead-zone + lerp camera tracking
│   ├── CollisionDispatcher.ts      # Contact callback routing across all entity pair types
│   ├── DebugOverlay.ts             # Debug key bindings and on-screen text
│   ├── LightRenderPipeline.ts      # Two-pass offscreen light rendering with additive blending
│   ├── MaskingSystem.ts            # Player-view polygon mask application
│   ├── IntroOverlay.ts + intro.css # HTML/CSS title screen + inline skin picker + mute button (GSAP-animated)
│   ├── TransitionOverlay.ts        # HTML/CSS level-transition cover (also the opaque boot cover)
│   └── SkinManager.ts              # Singleton: active skin + persisted progress (levels, last seed)
├── storage/                        # SafeStorage (typed, never-throwing localStorage wrapper)
├── audio/                          # AudioManager singleton (Howler.js: SFX, streamed music, mute, ducking)
├── entities/                       # BaseEntity + Player, Sentry, Exit, Gate, Switch, Torch, Anti
├── level/                          # Level, LevelSkeleton, LevelContext, ExitGroup
├── lidar/                          # LidarManager, LidarPulse, EdgeGlowSegment
├── light/                          # Light (Dynamic/Static), LightManager
├── particles/                      # ParticleEffect (pool-based), ParticleEffectManager
├── physics/                        # PhysicsManager (deferred body destruction)
├── input/                          # InputManager (mouse, touch, keyboard, gamepad), ActionMapping (device → PlayerActions),
│                                   #   GestureRecognizer (swipe)
├── utils/                          # MapUtils, LevelUtils, DepthScaling, LightUtils, CollisionUtils,
│                                   #   PhysicsUtils, SpriteUtils, EntityUtils, GraphicsUtils,
│                                   #   ColorUtils, MathUtils, RandomGenerator
└── particleEffectPreviewer/        # Standalone particle preview tool (separate Vite entry)
public/
├── assets/                         # fonts/, spritesheets/, textures/
├── og-image.png                    # 1200×630 link-preview screenshot (generated by CI; do not hand-edit)
└── particles.html                  # Entry for particle previewer
scripts/generate-og.mjs             # Playwright capture of the intro + live cave → public/og-image.png
.github/workflows/og-image.yml      # On push to main: build, capture, commit og-image.png if it visibly changed
vite.config.ts                      # Multi-entry: index.html + particles.html
```

## Architecture

**Game loop** (`World.update`): debug input (`DebugOverlay`) → player input → deferred physics cleanup → `world.step()` → entity updates → particles → LIDAR → camera (`CameraManager`) → light rendering (`LightRenderPipeline`) → player view mask (`MaskingSystem`) → LIDAR render → post-processing → debug text.

**Level lifecycle:** `ProcGenLevelsConfig` preset, resolved for the current depth by `DepthScaling.resolveProcGenForDepth` (see **Depth scaling**) → `RandomGenerator` (seeded) → map gen (Drunkard's Walk or Cellular Automata) → edge merging → `LevelSkeleton` (blueprint) → `Level` (creates all entities). On exit contact, `pendingReset` flag defers full teardown + rebuild to after `world.step()`.

**Input → intent:** `InputManager` collects raw device state (mouse, touch, keyboard, Gamepad API). `ActionMapping.resolvePlayerActions()` turns an `InputSnapshot` into a device-independent `PlayerActions` (`moveVector`, `attractorScreenPos`, `swipeVelocityPx`, `pointerReleasedScreenPos`, `fireLidar`). Key/button bindings live in `ActionBindings` (edit there to remap). `World.updateFromInput` passes the actions to `Player.handleInput()`, a small dispatcher over `handleLidar`, `handleAttractorMove`, `handleSwipe`, `handlePointerRelease` and `handleDirectionalMove`. All movement funnels through `applyDirectionalForce(direction, intensity, deltaTime)`. Player never knows which device produced an action.

**Lighting:** Each light raycasts against merged edge segments to build a visibility polygon. `DynamicLight` (player/sentry) rebuilds every frame; `StaticLight` computes once and uses a dirty flag to skip redundant redraws. All lights render via `LightRenderPipeline` to an offscreen `RenderTexture` with additive blending. GSAP tweens drive flicker/color oscillation — tweened directly on the `Light` instance properties (`radius`, `alpha`, `tint`) via a `tweenables` proxy object (see GSAP note below).

**LIDAR:** The `fireLidar` action (Space, double-tap, gamepad A/RB) makes `Player` call its `onFireLidar(origin)` callback (wired in `Level.createPlayer` to `LidarManager.fire`), so Player doesn't import LidarManager. Rays are cast once at construction; an expanding arc activates `EdgeGlowSegments` as the wavefront reaches them. Glows persist independently of the pulse.

## Non-obvious Patterns

- **Skins & persistence:** `SkinsConfig` presets bundle `ballColor`, `lightStart/End`, `trailStart/End`, and `bloom`/`crt` looks. `SkinManager.instance` owns the active skin and a `SafeStorage`-backed save (`activeSkinId`, `levelsCompleted`, `lastSeed`, key `pjx-echoes:save:v1`); storage failures fall back to memory silently. `Player` reads the active skin at construction (so level resets keep the look); live changes flow `SkinManager.setSkin` → `World.applySkin` → `Player.applySkin` + `World.applyFilterPreset`. Skins are picked on the intro screen (below); **K** (`ActionBindings.cycleSkin`, temporary preview control) still cycles them in gameplay. **Skin color rule:** skins recolor only the player. Keep each skin's ball / light start / trail start at roughly CIELAB ΔE ≥ 30 (or a clear hue gap) from every entity color (Torch gold, Anti pink/red, Sentry purple, Switch/Gate blue, Exit green/aqua). The hue wheel is nearly full, so clear space is cool cyan, orange, and low-chroma near-whites; never change entity colors to make room for a skin. Saved skin ids that no longer exist fall back to the default.
- **Intro screen & boot flow:** `IntroOverlay` (DOM, z-index 1100, above `TransitionOverlay`'s 1000) is created in `Game.init` after the world is built, over a dim scrim so the live cave previews the selected skin (ball/light/trail/bloom/CRT) via the normal `SkinManager.setSkin` → `World.applySkin` path. While it is open the world is **locked and physics-held** (`World.physicsHeld`: no `world.step()`, so sentries can't be consumed behind the menu; lights/particles still animate). The black `TransitionOverlay` cover fades out beneath it; there is no "DEPTH N" boot card (the Play button shows `Continue — Depth N` instead; level-exit transitions still use the card). **Play** calls `onPlay` *synchronously inside the user gesture* → `AudioManager.enableMusic(fadeIn)` (required for iOS audio), then `dismiss()` fades the intro onto the cave, keeps `pointer-events: all` until the fade ends (no tap leaks to the canvas), then `pointer-events: none` + removal, and finally `World.startPlay()` → `clearState()` + unlock (drops the Space/tap that pressed Play so it can't fire LIDAR or push the ball). Enter/Space start from anywhere except when the Mute button has focus (there they activate it); arrow keys move between skin cards. `intro.css` is a real stylesheet (hover/focus/media queries), unlike `TransitionOverlay`'s inline styles; per-skin colors are passed as CSS custom properties. Touch targets are ≥ 44px. Light colors change only via `Light.setColors()` (tweenables, per the GSAP rule). Sprite textures are pure white so `sprite.tint` is the true color — keep new skinnable textures white.
- **HUD:** `HudOverlay` (DOM + `hud.css`, z-index 900: above the canvas, below `TransitionOverlay` 1000 and the intro 1100) shows `DEPTH N` top-left and Mute + Title/Skins buttons top-right, padded by `env(safe-area-inset-*)`. Copy lives in `Config.Hud`. It owns no state: `Game` shows/hides it from `World.onInputLockChanged` (visible only while input is unlocked, so never over the intro/transitions or at boot, which keeps `generate:og` clean) and refreshes the depth while it is hidden. The container is `pointer-events: none`; only the buttons accept input, and they stop pointer/touch/key propagation and `blur()` after a click so taps never reach canvas steering/swipe/double-tap LIDAR and Space/Enter never fire LIDAR. **Title button:** `Game.openTitle()` → `World.pauseForMenu()` (sets `transitioning` + `physicsHeld`, `clearState()`; refused during a transition/exit) → `AudioManager.suspendMusic()` (fades out, sets `musicAllowed = false` so nothing restarts it) → a fresh `IntroOverlay(depth, onPlay, resume = true)` ("Resume — Depth N"). Play runs the normal `handlePlay` → `enableMusic` → `dismiss` → `World.startPlay()`; the cave is never regenerated. Debug text sits at `Config.Hud.debugTextOffsetY` so it clears the HUD row.
- **Audio (Howler.js):** Only `src/audio/AudioManager.ts` imports Howler; game code calls `AudioManager.instance.playSfx('lidar'|'bump'|'torch'|'anti'|'sentry'|'switch'|'exit')`, `playBump(speed)`, `duckMusic()` / `restoreMusic()`, `toggleMute()`. Files are static assets in `public/audio/{sfx,music}/` (never bundled); paths, volumes, throttles, ducking live in `AudioConfig` (`Config.Audio`). Keep `.mp3` FIRST in every `src` array: Howler picks the first codec the browser supports and does not fall back on a 404. SFX are Web Audio Howls (preloaded in `Game.init`); music is one `html5: true` looping Howl created lazily on the first gesture. **Missing/undecodable files warn once per asset and become silent no-ops. Never throw or loop on audio failure.** **Music is gated:** `startMusic()` is a no-op until `enableMusic(fadeInSeconds?)` is called (by Play on the intro), so the intro/cosmetics screens are silent while taps there still unlock audio/SFX. `onMuteChanged(cb)` lets UI (the intro mute button) stay in sync with the **M** key and persisted state. Autoplay unlock: `AudioManager` listens for `touchend`/`click`/`keydown` on `document`, registered *after* the SFX Howls exist so Howler's own unlock handler (which fills its unlocked HTML5 audio pool) runs first; `playSfx`/`startMusic` no-op until a real gesture (gamepad presses only `nudge()`, since browsers don't count them). Mute/master volume persist under `pjx-echoes:audio:v1`. Wiring stays out of entities: LIDAR via `LidarManager.onFired` (set in `World`, fires only when a pulse really starts), pickups/switch/bump in `CollisionDispatcher`, exit + ducking in `World`. Wall bumps use `|v · contact normal|` at begin-contact (pre-solve velocity) plus `bumpMinImpactSpeed` and a per-sound `minIntervalMs`. **M** (`ActionBindings.toggleMute`) mutes and works during transitions; the debug overlay (`` ` ``) shows audio/music state and any missing SFX.
- **Sentry map reveal:** `Config.MapReveal` (`MapRevealConfig.ts`): no `sentryTarget` of its own: the target is depth-driven (`DepthScalingConfig`, see **Depth scaling**) and `World` clamps it per cave to `Level.getInitialSentryCount()` (0 hides the pips), border color/thickness/alphas and pulse timings, plus the synthesized chime notes. `World` owns the per-cave count (reset in `tearDownWorld`/`setUpWorld`, never persisted) fed by `CollisionDispatcher`'s `onSentryCollected` (deduped via `Level.hasSentry`; ignored while transitioning/`pendingReset`) and exposes `onSentryProgress(cb)` / `getSentryProgress()`; `Game` forwards it to `HudOverlay.setSentryProgress` (pips under `DEPTH N`; `debugTextOffsetY` is 84 to clear them). On reaching the target, `MapRevealLayer` strokes all `level.getEdgesList()` once into two static additive `Graphics` (steady + wider flash) inside `mapRevealContainer` (in `worldContainer`, just under `lidarContainer`, so it scales with zoom, takes Bloom/CRT and LIDAR draws on top). A growing circle mask makes the wave, removed when it ends; no tiles or lightmap are touched. GSAP tweens a proxy object and `clear()` kills it on level teardown. SFX `mapReveal` (`public/audio/sfx/mapReveal.mp3`, optional): until it is loaded `AudioManager` plays a synthesized three-note sine chime through `Howler.masterGain` (so mute/master volume apply).
- **Depth scaling:** procedural caves are a pure function of depth (`levelsCompleted + 1`, via `World.currentDepth()`), so `(seed, depth)` fully determines a cave. `DepthScalingConfig` (in `ProcGenLevelsConfig.ts`) holds `ramp` keyframes (Depth 1 and 3: cave `size`, `percentOpen`, `maxWalkers`, `numExits` = switch/gate groups, gate radius, torch/anti/sentry counts, `sentryTarget`), `fullSizeDepth` (6), the `fullSize` counts and `maxTotalLights` (40). `utils/DepthScaling.ts` `resolveProcGenForDepth(depth)` linearly interpolates between keyframes (integers rounded, size rounded to even); the endpoint keyframe is `Standard`'s own values plus `fullSize`, and every depth ≥ `fullSizeDepth` is identical, so deep runs never grow past the caps. Spawn/exit/switch distances keep Standard's ratios to the cave size. It returns `{ options, sentryTarget, summary }`; `LevelUtils.createProcGenLevel` takes the resolved `ProcGenLevelOptions` (no tuning numbers in it), where the optional `torchCount`/`antiCount`/`sentryCount` replace the density `*Chance` fields (`Simple` still uses chances). **Light budget:** player + 2 per exit group + torches + antis + sentries ≤ `maxTotalLights`; Sentries (dynamic lights) are trimmed first. Tune the table in the config, not in code. The debug overlay (`` ` ``) shows `Depth N | Cave WxH | … | reveal N | lights N`. Practice rooms never go through this. **Changing Depth 1's tuning changes the OG screenshot** (see below).
- **Practice mode (3-room tutorial):** `PracticeConfig` (`Config.Practice`) defines three hand-crafted rooms as ASCII grids (`#` wall, `.` floor, `P` spawn, `T` torch, `A` anti, `S` sentry, `s` switch, `G` gate, `E` exit; rows equal width, fully walled). `LevelUtils.createLevelFromAscii` parses them into the same `LevelSkeleton` + merged edges and calls the shared private `LevelUtils.buildLevel` (also used by procgen), so physics/lighting/LIDAR/zoom/skins/map reveal are identical. `ExitGroup.switchPosition` is optional (Room 1's exit has no switch/gates; a room with gates needs `s`). `World.practiceIndex` (`null` = normal play) selects the level in `setUpWorld`; **practice never calls `recordLevelCompleted` or `setLastSeed`**, so saved `levelsCompleted`/`lastSeed` are untouched and practice progress is not persisted (a reload returns to the intro). `World.startPractice()` / `leavePractice()` swap the cave behind the intro scrim; completing a room advances the index at the covered swap and, after the last room, clears it (procedural play at the unchanged `DEPTH N`). Per-room `sentryTarget` clamps the map-reveal target (0 in Rooms 1 & 2 hides the pips; Room 3 has 4 Sentries for a target of 3). Transition cards come from `World.nextCard()` (`PRACTICE n / 3` + optional subtitle; hand-off uses the normal `DEPTH N` card with `handoffSubtitle`); `TransitionOverlay.show()` takes `{ title, subtitle? }` (no subtitle = rotating flavor). `HudOverlay.setLabel()` shows `PRACTICE n / 3`; `Game.hudLabel()` derives it. **Intro:** `IntroOverlay` takes `IntroOptions` (`resume`, `playLabel`, `secondary`): a secondary pill beside Play: **Practice** on boot (`Game.handlePractice`), **Skip practice** when re-opened mid-practice (`handleSkipPractice`), none on a normal-play resume. All three go through `Game.finishIntro()` (music enabled inside the gesture). Enter/Space still means Play unless the secondary button has focus. **Room 1 LIDAR hint:** `PracticeHint` (bottom-center, `pointer-events: none`, safe-area padded, touch vs desktop copy via `(pointer: coarse)`) shows while Room 1 is playable, hides during locks, and is retired for good by `World.onLidarFired` (the real pulse event) or on leaving Room 1.
- **Bloom/CRT presets:** Bloom is `AdvancedBloomFilter` (only pixels above `threshold` bloom, so darks stay black). The blur is Kawase with fixed contiguous `kernels` (`[0,1,2,3]`, set in `FiltersConfig`) — don't use auto `blur`/`quality` kernels (gappy offsets render as blocky repeating squares around lights); skins vary bloom `threshold`/`bloomScale`/`enabled` and CRT params/`enabled`. Disabled filters are skipped by PIXI; if both are off the whole pass is skipped. PIXI already clips filter bounds to the viewport, so don't add `filterArea`.
- **Never lower `resolution` on a world filter:** PIXI renders the whole `worldContainer.filters` chain at the *minimum* `resolution` of all its filters (even disabled ones), so a half-res bloom softens the entire world and makes it shimmer when the camera moves. Keep filter `resolution` at 1. CRT `noise` is added to every pixel including black, so keep it low (0.087) to keep darks crisp.

- **Level transitions:** `TransitionOverlay` is an HTML/CSS overlay (DOM, outside the canvas, so it survives `reset()`, ignores bloom/CRT, and stays full-screen on resize via CSS). It is created opaque in `Game.init` before the world as the boot cover, then fades out under the intro screen. Timings/copy live in `Config.Transition`. On exit, `World` sets `transitioning` (input is discarded, edge flags drained), fades in, swaps the level via `reset()` only once `coverReady` (inside `update()`, after `world.step()`), holds, fades out, then `InputManager.clearState()` and unlock. Exit contacts and level-completion counting are ignored while transitioning. Depth shown is `levelsCompleted + 1`. `hide()` sets `visibility: hidden` + `pointer-events: none` on completion.
- **OpenGraph image automation:** `index.html` carries static OG/Twitter tags pointing at `https://pjx-echoes.vercel.app/og-image.png`. `scripts/generate-og.mjs` (never part of `npm run build`, so Vercel stays fast) serves `dist/` with Vite's `preview()` API, drives headless Chromium (`playwright-core`, forced SwiftShader software WebGL) at 1200×630 against `/?seed=echoes-5` (always the Depth 1 cave: a fresh browser has `levelsCompleted` 0, so re-pick the seed by sweeping `--seed`/`--out` whenever Depth 1's tuning in `DepthScalingConfig` changes), waits for fonts + the `TransitionOverlay` cover (`[data-echoes="transition-cover"]`) to be `visibility: hidden` + the last intro item (`.echoes-intro__mute`) at opacity 1, then screenshots. It fails on page errors/WebGL errors or a black/wrong-size image (writing `og-debug.png`, gitignored), and keeps the committed PNG unless ≥0.25% of pixels changed (`pixelmatch`; CRT noise/flicker alone is ~0.01%). If you rename those intro/cover hooks or change intro timings, update the script's wait. The workflow commits only when the PNG changed, with **no `[skip ci]`** (Vercel honors it and would skip deploying the new image); loop protection is `GITHUB_TOKEN` pushes + `paths-ignore` + a `github-actions[bot]` actor guard. `package-lock.json` is committed (CI uses `npm ci`). If the intro layout/skin look changes, re-run the script locally and commit the new PNG.
- **PWA / offline:** `vite-plugin-pwa` (`injectManifest`, `registerType: 'autoUpdate'`, `devOptions.enabled: false`) builds `dist/sw.js` from `src/sw.ts` and emits `dist/manifest.webmanifest` (`display: fullscreen` so Android WebAPKs get true immersive fullscreen, falling back to standalone; `#000000`; the intro overlay pads for `env(safe-area-inset-*)` so UI clears camera cutouts). `src/pwa.ts` (called from `main.ts`) registers the worker in production only; in dev it *unregisters* stray workers/caches (`workbox-*`, `echoes-*`) left by `vite preview`. The precache is `globPatterns` minus `globIgnores` in `vite.config.ts`: **new runtime assets under `public/` are precached automatically if their extension is in `globPatterns`** (add the extension otherwise); `og-image.png`, `README.txt`, `particles*` and `audio/music/**` are excluded. **Music is deliberately not precached:** `main.mp3` is streamed with HTTP Range requests (`html5: true`), which precache routes answer with 200, so `sw.ts` serves it from its own cache `echoes-music-v1` (`CacheFirst` + `CacheableResponsePlugin({statuses:[200]})` + `RangeRequestsPlugin`) and warms that cache at install. **Bump `MUSIC_CACHE` in `sw.ts` if `main.mp3` is replaced**, and add any new music file to that route. `sw.ts` is not typed against the WebWorker lib (declares its own `self`). Icons are generated by `npm run generate:icons` (`scripts/generate-icons.mjs`, needs `sharp`) into committed `public/icons/`; `generate-og.mjs` blocks service workers. `vercel.json` sets `no-cache` on `/sw.js` and the manifest so installed devices pick up deploys. iOS standalone meta tags live in `index.html`. Verify offline with `npm run build && npm run preview`, DevTools → Offline.
- **Camera zoom:** `CameraConfig.Zoom` (`minZoom`/`maxZoom`/`defaultZoom`, sensitivities, `smoothing`, `baseScale`). `CameraManager` owns `targetZoom`/`currentZoom` (eased exponentially; persists across level resets, not across reloads) and sets `worldContainer.scale = baseScale * zoom`. **All camera math is in screen px** (`sprite * scale + container offset`); the dead zone stays screen-sized, and zoom pivots about the screen center. Screen→world is `(screen - container.xy) / (PPM * scale)` (`Player.handleInput` context carries `scale`; swipe velocity is divided by it too). `getCameraOffset()` is the visible area's top-left in **world px** (visible size = viewport / scale). The viewport-sized lightmap stays 1:1 with the screen: `lightsContainer` gets `scale = 1/s` and position `-container.xy/s`, and `LightRenderPipeline` sets `tempLightmapContainer.scale = s` and culls with `viewport / s`. Don't add `filterArea`. Input: `InputManager` accumulates wheel/pinch as a log-space `zoomImpulse` (drained in `update()`/`clearState()`); `ActionMapping` exposes `zoomImpulse`, `zoomRate` (keys `=`/`+`, `-`, gamepad RT/LT analog `buttonValues`, D-pad Up/Down) and `zoomReset` (`0`). `World.updateFromInput` applies them only after the `transitioning` guard, so the intro and level transitions ignore zoom. **Pinch:** a second finger calls `beginPinch` (silently cancels pointer/swipe/tap state, no `justReleased`) and sets `suppressUntilAllUp`, so single-finger input stays ignored until *all* fingers lift (no swipe/attractor/double-tap LIDAR from a pinch). The canvas has `touch-action: none` and non-passive `wheel`/`touchmove` listeners.
- **Gamepad support:** Native Gamepad API, polled in `InputManager` (standard mapping). Left stick is deadzoned (`Config.Movement.Gamepad.stickDeadzone`) and rescaled to 0..1 magnitude, so gentle tilts move slowly. Buttons use `justPressed` edge detection. A gamepad stick takes precedence over WASD for `moveVector`. **Snap-back filter:** `Player.applyDirectionalForce` re-aims velocity at *any* non-zero stick direction (intensity only scales force), so the thumbstick springing through center on release would reverse the ball. `InputManager.isStickSnapBack` opens a short window (`Gamepad.SnapBack` in `MovementConfig`) after a rapid drop toward center and zeroes opposite-direction readings below `maxMagnitude` during it; a stronger push or window expiry resumes input. Its state is reset in `clearState()`.
- **Config barrel pattern:** `Config.ts` is a re-export barrel that assembles domain-specific configs (`CameraConfig`, `PhysicsConfig`, etc.) into the familiar `Config.X` shape. All existing code imports `{ Config }` unchanged. Individual domain files (`MovementConfig`, `DebugConfig`, etc.) can be imported directly by subsystems that only need one domain.
- **Config-driven entity creation:** `EntitiesConfig.ts` maps each `EntityType` to a full preset (sprite, body shape/fixture/collision mask, light type, particle effect). `BaseEntity` exposes `buildSprite()`, `centerOf()`, and `buildBody()` static helpers that consume these presets. Adding a new entity type means adding a config entry and a class extending `BaseEntity`.
- **Deferred physics destruction:** Planck.js forbids destroying bodies during `step()` or contact callbacks. `PhysicsManager` queues bodies and destroys them at the start of the next frame. Level reset is also deferred via `pendingReset`.
- **Coordinate system:** Physics in meters (1 unit = 1m). Rendering multiplies by `Config.PixelsPerMeter` (16). All entity sizes/positions are in meters; only sprite placement uses pixels. Planck bodies are centered at their midpoint; PIXI sprites origin at top-left. Entity position sync subtracts the entity's radius/half-width before converting to pixels (e.g., `(body.x - radius) * PPM`).
- **Singleton managers:** `LightManager.instance` and `ParticleEffectManager.instance` are global registries. Entities register/unregister in their constructor/destroy methods.
- **Game feel (gate/pickup juice):** `Config.GameFeel` (`GameFeelConfig.ts`) holds durations/intensities; burst looks (counts, colors, speeds, lifetimes) live in `ParticleEffectsConfig` (`GateDissolve`, `TorchBurst`, `AntiBurst`, built by its `burst()` helper). **One-shot bursts:** `ParticleEffectOptions.burstCount` makes `play()` emit that many particles at once and stop emitting; call `ParticleEffectManager.playBurst(container, type, positionPx, tint?)` (template rebuilt from config each call, so a `tint` never leaks; optional per-type `maxPoolSize`, warns once when full). Bursts go in `postEntitiesContainer`. `removeAllEffects()` *returns pooled effects to the pool* (not destroy) so exiting mid-burst can't eat pool slots. **Wiring:** gate dissolve in `Level.onSwitchPressed` (tint = `Gate.color` lightened; no shake); torch/anti bursts in `CollisionDispatcher.playPickupBurst` at the body position (Sentry pickups deliberately have no juice: it was invisible in playtesting); `onAntiCollected` → `World` → `CameraManager.shake()`. **Light channels:** `Light.tweenables` also has `radiusMul`/`alphaMul` (default 1, multiplied in `Light.update`) for transient effects: `DynamicLight.flickerSting()` uses them so it never fights the base-radius tween (`radius`) or the endless flicker loop (`alpha`); `DynamicLight.pulseBaseRadius()` (Torch) is an overshoot timeline in the same `changeRadiusTween` slot as plain radius changes (targets come from `options.baseRadius`, so rapid pickups can't drift). **Camera shake convention:** it is a screen-px offset layered on `worldContainer` *after* zoom/follow/clamp; `updateCamera` strips last frame's offset first, so soft-follow and clamping never see it, and `counteractWorldTransform()` runs after so the lightmap stays pinned. Frame-driven (no GSAP), restarts rather than stacks; keep `frequencyHz` low (~20) because at 60fps anything near 40Hz+ aliases into almost no visible motion; skipped when `GameFeel.AntiSting.shake.enabled` is false or `prefers-reduced-motion: reduce`; `World.tearDownWorld` calls `clearShake()`. Only negative Anti hits shake; never add shake to gate unlocks.
- **Particle pool cap:** `ParticleEffectManager.playEffect()` returns `ParticleEffect | null`. It returns `null` (with a console warning) when the pool for a given effect type is at `MAX_POOL_SIZE`. Callers must handle the null case.
- **Container hierarchy matters:** `World.setUpContainersInOrder()` defines render order. `lightsContainer` position is offset to counteract camera movement (viewport-aligned). `entityContainerGroup` wraps pre/main/post entity layers for unified player-view masking.
- **Seeded RNG:** `RandomGenerator` wraps `seedrandom`. All procedural generation (map, entity placement, exits, gates, switches) flows through it for reproducibility.
- **Gentle vs instant destroy:** `gentlyDestroy()` fades lights/particles before cleanup; `destroy()` is immediate. Both defer physics body removal.
- **GSAP + PixiPlugin conflict:** Never tween a `Light` instance directly with GSAP. PixiPlugin intercepts `alpha` and `tint` on PIXI display objects. All light tweens must target the `tweenables` proxy object on the `Light` instance (`light.tweenables.alpha`, `light.tweenables.tint`, `light.tweenables.radius`), which `Light.update()` copies back each frame.

## Refactoring Decisions

### World.ts Decomposition

`World.ts` was reduced from ~900 to ~230 lines by extracting 5 focused subsystems:

- **Why decompose?** World had too many concerns: camera tracking, collision dispatch, debug UI, light rendering, and masking. Each had distinct state and update logic. Testing, understanding, and modifying any one concern required reading through unrelated code.
- **Why these 5?** Each subsystem has a single responsibility and clear interface. `CameraManager` owns camera state; `LightRenderPipeline` owns rendering to texture; `DebugOverlay` owns debug input and display. World orchestrates them in the game loop.
- **Trade-off:** Slightly more verbose at the call site (instead of `this.updateCamera()`, now `this.cameraManager.updateCamera()`), but clarity wins. Each subsystem can be tested, understood, and reused independently.

### Config Barrel Pattern

Rather than splitting `Config` into per-subsystem imports (requiring 12+ call sites to update), we use a barrel that assembles domain configs into one object:

- **Why a barrel?** `Config.Camera`, `Config.Physics`, `Config.Movement` reads naturally. No import breakage — all existing code unchanged.
- **Why not full domain split?** Entity type constants (Player, Sentry, Wall, etc.) and `PixelsPerMeter` are used by 12+ files each. Splitting them gains no SRP benefit and adds coupling surface. Keeping them in the barrel respects the "minimal coupling" principle.
- **DebugConfig has no `as const`:** Intentional. `DebugOverlay` mutates debug flags at runtime (e.g., `Config.Debug.showDebugText = !Config.Debug.showDebugText`). The barrel pattern ensures both the imported and the exported reference are the same object.

### Entity Construction Helpers

`BaseEntity.buildSprite()`, `centerOf()`, and `buildBody()` static methods eliminate ~25 lines of boilerplate per entity class:

- **Before:** Each entity constructor manually created sprite, calculated center, built physics body — same code repeated 7 times.
- **After:** One line per step: `const sprite = Player.buildSprite(preset, spawnPoint)`.
- **Trade-off:** Introduces an extra layer, but boilerplate elimination is worth it. The helpers are domain-specific and unlikely to be reused elsewhere.

### Lighting Optimizations

Profiling-driven work, not speculative. Measured impact:

- **Raycasting: 0.1–0.2ms per frame** (< 1.2% of 60fps budget)
  - Removed O(N log N) sort (rays already in angular order)
  - Removed redundant `Math.sqrt(r_dx² + r_dy²)` (ray magnitude is always 1 from cos/sin)
  - Reuse single ray object instead of 360 per-frame allocations
- **Spatial indexing deferred.** Adding a grid or quadtree would add ~500 lines of code and test burden for < 1% frame savings. If raycasting grows above ~2ms on larger levels, revisit. Current profiling doesn't justify the complexity.

### Bundle Size Optimization

Split single 846 KB shared chunk into separate vendor bundles:

- **Why?** Vite auto-shares code between two entry points (index.html and particles.html). Both import PIXI, Planck, and GSAP, so they landed in one "ParticleEffectManager" chunk that bundled the whole vendor stack.
- **Result:** Game code changes no longer invalidate the entire vendor bundle in cache. Vendors (PIXI, Planck, GSAP) are now 763 KB, 214 KB, 70 KB respectively — one-time downloads. Game code chunk shrank from 305 KB to 79 KB.
- **Trade-off:** Slightly more HTTP requests (4 instead of 2), but each is cached independently. For Vercel or any modern CDN, this is a net win on repeat visits.

### Code Quality: Conservative Fixes

Removed only verified dead code and fixed clear bugs:

- `shootRaysFromPoint()` — zero callers (LidarPulse rolls its own ray loop)
- `MapUtils.renderMap()` — zero callers (grep-verified)
- `PhysicsManager.ts` naming — obvious typo fix
- `CameraManager` level guards — missing null-check added

Did not refactor working code or add speculative features.

### Deferred Work

**Spatial indexing for raycasting:** Profiled at scale (47 lights, 100+ wall segments) and ruled out. The AABB pre-filter in `DynamicLight.update()` already culls ~90% of segments — avg 10 segments/light survive (max 29), yielding ~117k ray×segment tests/frame at ~1.10ms. A spatial grid would halve tests to ~58k for ~0.5ms savings, which does not justify the complexity. The bottleneck is **light count**, not segment density. Revisit only if dynamic light count grows significantly above ~50 or raycast time exceeds 3ms. If optimization is needed, reducing `numRays` for small-radius lights (e.g., sentries at radius 4 don't need 360 rays) is the higher-value lever. The debug overlay (`` ` `` key) reports `Lights`, `Avg segs/light`, `Max segs/light`, and `Ray×Seg tests/frame` for ongoing monitoring.

**CI/CD pipeline:** Not set up. Would add safety (prevents regressions) and enforce code quality gates. Worth adding after the project stabilizes.

**Test suite:** No tests configured. Worth reconsidering if:
- More developers contribute
- Refactoring becomes frequent
- Bugs from regressions increase
