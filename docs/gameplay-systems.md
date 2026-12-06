# Gameplay systems

Depth scaling, Sentry map reveal and game-feel juice.

## Depth scaling

- Procedural caves are a pure function of depth (`levelsCompleted + 1`, via `World.currentDepth()`), so `(seed, depth)` fully determines a cave.
- `DepthScalingConfig` (in `ProcGenLevelsConfig.ts`) holds:
  - `ramp` keyframes (Depth 1 and 3): cave `size`, `percentOpen`, `maxWalkers`, `numExits` (= switch/gate groups), gate radius, torch/anti/sentry counts, `sentryTarget`;
  - `fullSizeDepth` (6) and the `fullSize` counts;
  - `maxTotalLights` (40).
- `utils/DepthScaling.ts` `resolveProcGenForDepth(depth)` linearly interpolates between keyframes.
  - Integers are rounded; size is rounded to even.
  - The endpoint keyframe is `Standard`'s own values plus `fullSize`.
  - Every depth ≥ `fullSizeDepth` is identical, so deep runs never grow past the caps.
  - Spawn/exit/switch distances keep Standard's ratios to the cave size.
- It returns `{ options, sentryTarget, summary }`.
  - `LevelBlueprint.buildProcGenBlueprint` takes the resolved `ProcGenLevelOptions` (no tuning numbers in it).
  - The optional `torchCount`/`antiCount`/`sentryCount` replace the density `*Chance` fields.
- **Light budget:** player + 2 per exit group + torches + antis + sentries ≤ `maxTotalLights`.
  Sentries (dynamic lights) are trimmed first.
- Tune the table in the config, not in code.
- The `?debug` overlay's state block shows `Depth N | Cave WxH | … | reveal N | lights N` (built by `FlowLabels.caveDebugLine`).
- Practice rooms never go through this.
- **Changing Depth 1's tuning changes the OG screenshot** (see `build-and-deploy.md`).

## Sentry map reveal

- `Config.MapReveal` (`MapRevealConfig.ts`) holds border color/thickness/alphas, pulse timings and the synthesized chime notes.
  It has no `sentryTarget` of its own.
- The target is depth-driven (`DepthScalingConfig`, see **Depth scaling**).
  The lifecycle `session` step clamps it per cave to `Level.getInitialSentryCount()` (0 hides the pips).
- The per-cave count lives in `GameFlow`, never persisted:
  - `beginCave(target)` resets it when a level attaches (lifecycle `session` step); `endCave()` clears it on detach.
  - `CollisionDispatcher`'s `onSentryCollected` fires only for first-time pickups (deduped via `Level.hasSentry`).
  - `SentryReward.onPickup` calls `flow.recordSentryPickup()`, which returns `'ignored'`, `'counted'` or `'completed'` (once per cave).
  - It counts pickups during normal play and while the new cave fades in (`acceptsPickups()`: physics already steps in `revealing`, so a Sentry that bounces into the idle player behind the card is consumed and must count, or a target clamped to the spawned Sentries could become unreachable).
    It ignores them behind the intro, in the old cave during an exit, with no target, or past the target.
- `World` exposes `onSentryProgress(cb)` (an `Emitter` subscription with a `{ collected, target }` payload; returns an unsubscribe) / `getSentryProgress()`, both backed by `SentryReward`.
  `Game` forwards progress to `HudOverlay.setSentryProgress` (pips under `DEPTH N`).
- On `'completed'`, `MapRevealLayer.reveal` strokes the cave once with `traceContourLoops(level.getContourLoops(), …)`.
  - The input is the rounded contour tessellation: about 5x the old blocky segment count, ~5.8k segments at Depth 6.
  - It is a one-off build, not benchmarked on a tablet: check there if a hitch shows.
  - It draws into two static additive `Graphics` (steady + wider flash) inside `mapRevealContainer`.
  - `mapRevealContainer` is in `worldContainer`, just under `lidarContainer`: it scales with zoom, takes Bloom/CRT, and LIDAR draws on top.
- A growing circle mask makes the wave and is removed when it ends.
  No tiles or lightmap are touched.
- GSAP tweens a proxy object, and `clear()` kills it on level teardown (the lifecycle `levelEffects` detach step).
- SFX `mapReveal` (`public/audio/sfx/mapReveal.mp3`, optional):
  - Until it is loaded, `AudioManager` plays a synthesized three-note sine chime.
  - The chime goes through `Howler.masterGain`, so mute/master volume apply.

## Sentry Echoes (Modes drawer modifier)

- Off by default (`ModeSettingsData.sentryEchoes`, one `Config.Intro.modes` row), so normal play and the OG capture are unchanged. Switching it off clears the live pings at once.
- When a Sentry hits a wall, `CollisionDispatcher`'s `sentryHitWall` handler passes the contact point and the Sentry's centre to `World.onSentryHitWall`, which queues it on `EdgeRevealLayer` while the mode is on. The handler runs inside the physics step, so the hit is only recorded there; the layer finds the wall and traces it in `update()`.
- Pure `lidar/EdgeReveal`:
  - `nearestEdge`: the wall edge nearest the contact point, by a grid query, not Planck's chain child index, since `loopsToVertexRings` may drop vertices.
  - `wallRunRanges`: the continuous wall the Sentry hit. It follows the loop both ways for up to `LidarConfig.sentryEcho.reach` (3 m), stops early at an outside corner (where the wall turns away from the Sentry's centre, LIDAR's silhouette rule), and carries on round inside corners, pockets and staircase diagonals. A stop lands on an edge boundary: at most one ~0.16 m chord past the exact silhouette on a rounded corner. The run is split where it crosses the loop's start.
  - `shouldMerge`: drops a hit near a ping that is still young. A Sentry grazing a wall fires a begin-contact for every chain edge it crosses.
  - `pingAlpha`: a short hold, then a linear fade.
- A ping is a fading glow in the Sentry light's purple (a 0.3 s hold, then a 1.8 s fade). It never touches LIDAR coverage, so it never maps the cave. At most `maxPings` are live; beyond that the oldest is dropped.
- It is visible in Hardcore Mode, like LIDAR (rendering-and-input.md). `?debug` counts the live pings (`echoes N` on the LIDAR counter line).
- Cleared on every level teardown (the lifecycle `levelEffects` detach step).

## Game feel (gate/pickup juice)

- `Config.GameFeel` (`GameFeelConfig.ts`) holds durations/intensities.
- Burst looks (counts, colors, speeds, lifetimes) live in `ParticleEffectsConfig` (`GateDissolve`, `TorchBurst`, `AntiBurst`, built by its `burst()` helper).

### One-shot bursts

- `ParticleEffectOptions.burstCount` makes `play()` emit that many particles at once and stop emitting.
- Call `ParticleEffectManager.playBurst(container, type, positionPx, tint?)`.
  - The template is rebuilt from config each call, so a `tint` never leaks.
  - There is an optional per-type `maxPoolSize`; it warns once when full.
- Bursts go in `postEntitiesContainer`.
- `removeAllEffects()` *returns pooled effects to the pool* (not destroy), so exiting mid-burst can't eat pool slots.

### Wiring

- Gate dissolve: `Level.onSwitchPressed` (tint = `Gate.color` lightened; no shake).
- Torch/anti bursts: `CollisionDispatcher.playPickupBurst` at the body position.
- Sentry pickups deliberately have no juice: it was invisible in playtesting.
- `onAntiCollected` → `World` → `CameraManager.shake()`.

### Light channels

- `Light.tweenables` also has `radiusMul`/`alphaMul` (default 1, multiplied in `Light.update`) for transient effects.
- `DynamicLight.flickerSting()` uses them, so it never fights the base-radius tween (`radius`) or the endless flicker loop (`alpha`).
- `DynamicLight.pulseBaseRadius()` (Torch) is an overshoot timeline in the same `changeRadiusTween` slot as plain radius changes.
  Targets come from `options.baseRadius`, so rapid pickups can't drift.

### Camera shake convention

- It is a screen-px offset layered on `worldContainer` *after* zoom/follow/clamp.
  - `updateCamera` strips last frame's offset first, so soft-follow and clamping never see it.
  - `counteractWorldTransform()` runs after, so the lightmap stays pinned.
- It is frame-driven (no GSAP) and restarts rather than stacks.
- Keep `frequencyHz` low (~20): at 60fps anything near 40Hz+ aliases into almost no visible motion.
- It is skipped when `GameFeel.AntiSting.shake.enabled` is false or `prefers-reduced-motion: reduce`.
- `CameraManager.detach()` (the lifecycle `camera` step) calls `clearShake()`, so no offset carries into the next cave.
- Only negative Anti hits shake; never add shake to gate unlocks.
