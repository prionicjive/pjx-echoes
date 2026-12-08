# CLAUDE.md

2D cave-exploration game: TypeScript, PIXI.js v8, Planck.js, GSAP. Seeded procedural caves, raycast lighting, physics movement, LIDAR pulses. Live: https://pjx-echoes.vercel.app/

## Commands

```
npm run dev          # Vite, http://localhost:5173
npm run check        # tsc --noEmit && vitest run && knip && vite build (run before pushing; CI runs it on PRs, Node 22)
npm test             # Vitest single run (pure Node, ~3s); test:watch for watch mode
npm run knip         # unused files/exports/deps, any finding fails; not class members, so grep before deleting
npm run generate:og  # regenerate public/og-image.png (docs/build-and-deploy.md)
```

URL params: `?seed=<string>` forces the first cave's seed; `?debug&depth=N` its depth (one-shot, never saved; seed + depth reproduce a cave on any device, since depth otherwise comes from saved progress); `?debug` (any build) one DOM overlay: timings, counters, game state, A/B + debug toggle buttons (no hotkeys), Copy text starts with `commit <sha> <branch> (<env>)` so a pasted reading names its build, zero cost without it; `?leakcheck` (dev) leak metrics, combinable with `?debug`. See docs/performance.md.

## Tests

Vitest, `src/**/*.test.ts` colocated, pure logic only (no PIXI renderer, Planck stepping, DOM or audio): extract pure logic (see `level/AsciiRoom.ts`) instead of mocking PIXI. `src/testing/` holds test-only helpers; production never imports it. Golden pins are inline snapshots: if generation changes on purpose, review the diff, then `npx vitest run -u`. A failing Depth 1 guardrail means re-verify `OG_SEED` in `scripts/generate-og.mjs`. `noImplicitOverride` is on.

**Guardrails are tests, not prose:** module purity, howler isolation, no PIXI arc calls, one `shake()` call site, no GSAP on a `Light` outside `Light.ts`, no Math.random in the Stalker AI (`architecture.test.ts`), filter resolution/DPR 1, bloom kernels, CRT noise, `.mp3` first, skin ΔE, mask symmetry, light budget, frozen debug defaults (`configInvariants.test.ts`), one factory per type (`entityFactories.test.ts`), contact-rule coverage (`core/ContactRouting.test.ts`), backticked doc symbols exist (`docRefs.test.ts`, external names in its `ALLOWLIST`), plus knip. When one fails, read the test.

## Layout

`src/config/` (domain configs, barrel `Config`), `core/` (Game, World + collaborators, GameFlow, camera, lighting pipeline, overlays), `ai/` (pure enemy AI: `NavGrid`, `StalkerBrain`), `entities/`, `level/`, `lidar/`, `light/`, `particles/`, `physics/`, `input/`, `audio/`, `storage/`, `utils/`, `dev/` (dev-only), `particleEffectPreviewer/` (separate Vite entry).

## Architecture map (detail: docs/architecture.md)

- **World** runs the loop and lifecycle; `StageLayers` (containers, lightmap, resize), `PostFx` (one `BloomCrtFilter`), `TransitionDirector`, `SentryReward`, `WorldDebugProbe` do the rest. Multi-subscriber events use the pure `Emitter<T>`.
- **Level build:** pure `LevelBlueprint` (seeded map gen → `CaveContourUtils.buildCaveContours` → placement into a `LevelSkeleton`; ASCII practice rooms via `AsciiRoom`), then `LevelFactory.create` makes it live. Tiles are `TileKind`; golden-pinned in `blueprintGolden.test.ts`.
- **Debug:** `DebugOverlay` (`dev/DebugOverlay`, plain DOM, buttons only) exists only under `?debug`; there are no debug hotkeys. Everything reads the read-only `DebugFlags` (`core/DebugFlags`, pure, the only `?debug` parser; frozen `DebugConfig` defaults without `?debug`); only `DebugOverlay` holds the writer. Readout text is pure `DebugReadout`. Never mutate `Config.Debug`.
- **Session state** lives in pure `GameFlow` (phases, practice index, Sentry count, one-shot seed / depth overrides, which a light-out restart re-arms), never in World. Sentry pickups count in `playing` and `revealing` (`acceptsPickups()`: physics steps while the new cave fades in).
- **Lifecycle:** `LEVEL_STEP_ORDER` in `core/LevelLifecycle`; per-level subsystems implement `LevelBound`.
- **Fixed timestep (T14):** physics steps at exactly 60 Hz (`PhysicsConfig.Step`, pure `FixedStepClock`): 0-5 steps per frame, frame times near whole steps snap to them, the clock resets on level swap and while the menu holds physics. Per step `BaseEntity.beginStep()` records the start pose and runs `fixedUpdate` (forces, kicks, AI); per frame `update(dt, alpha)` draws at `renderPose(alpha)`, interpolated between the last two steps (sprite, light, trail, so the camera too). LIDAR fires from the body's real position.
- **Entities:** one `EntityRegistry` per `Level`, built from `spawnListFromSkeleton()` via `ENTITY_FACTORIES`; contacts route through `CONTACT_RULES` / `routeContact()`; entities get a `LevelContext`. The managers (`LightManager`, `ParticleEffectManager`, `AudioManager`) are still singletons: `BaseEntity`, `CollisionDispatcher` and `Level` call them through `.instance`. `LevelContext.services` carries the same three for new level code (`Level`'s Stalker hit / kill path is its first reader); new code takes them from there and adds no `.instance` call under `entities/`.
- **Input:** `InputManager` → `InputSnapshot` → `ActionMapping.resolvePlayerActions()` → `PlayerActions` → `Player.handleInput()`. Movement is a constant force per fixed physics step (not dt-scaled; input records a steering command, `Player.fixedUpdate` applies it each step). Esc / Start = `PlayerActions.pause`; while the intro is open the pad goes `MenuPad` → `MenuIntent` → `IntroOverlay`, with spatial focus from pure `MenuNav` (docs/ui-and-flow.md).
- **Hardcore Mode:** normal play plus the `HardcoreConfig` values (every Hardcore cave starts at `startZoom` 1.8; the player trail lives on the unmasked `StageLayers.playerTrailContainer`). Persisted pure `ModeSettings` (`World.modeSettings`: `set`/`isOn`/`onChange`; the `?debug` Hardcore button toggles it). Players toggle it in the intro's Modes drawer (`ModesDrawer`): a new modifier is a `ModeSettingsData` boolean + one `Config.Intro.modes` row; while open, Esc / B / Start only close the drawer (`decideIntroAction` → `closeDrawer`). `MaskingSystem` puts `LightFalloffFilter` on `entityContainerGroup` (samples the lightmap, soft falloff; never PIXI's red-channel alpha mask; other lights keep normal strength inside the player's view and fade at the same edge), its `filterArea` set each frame to the player light's box by `clipToLight()` (off-screen box → automatic bounds: PIXI draws a filter skipped for an empty area UNMASKED); LIDAR / map reveal stay unmasked; off = no filter at all (docs/rendering-and-input.md).
- **Stalker** (docs/gameplay-systems.md): a dark enemy (no light). `Level` keeps the blueprint map as a pure `NavGrid` (BFS distance fields, gate tiles blocked until their switch opens); the pure `StalkerBrain` turns line of sight + position into a desired velocity per physics step through a swappable strategy (`senses` default, `alwaysKnows` behind the `?debug` Stalker button), only while `LevelContext.isGameplayActive()`. LIDAR hurts it once per pulse: `LidarManager.onPulseFront` → `Level.onPulseFront()` (per frame, the front's id + disc test in `PulseFrontTracker`); a kill maps every wall within 6 m through rock with `LidarManager.revealArea()` (claims coverage, stroked on `Config.Stalker.revealGradient`); in Hardcore, killing a cave's last Stalker reveals the whole cave the same way (`Level.revealCleared()`) and eases the zoom out. Its red glow is an additive halo sprite breathed by the pure `StalkerGlow`, never a `Light`. No Math.random in its AI (`architecture.test.ts`).
- **Light as health** (docs/gameplay-systems.md): the player light's `options.baseRadius` is their health (a per-player copy). Stalker stings cost 2 m (floor 1 m) and the third always puts the light out (`LightHealth.stungRadius`), torches heal 2 m, and `DynamicLight.fadeBaseRadius()` fades it in `Player.fixedUpdate` only while `LevelContext.isGameplayActive()` (rate: `Config.Player.lightFade`, World → `LevelOptions` → `SpawnEnv` → Player; 0 in practice). World's `checkLightOut()` runs after the physics steps: `flow.requestDeath()` → `deathPending` → silence (`silenceMusic`) and the light-out card (a line from `public/text/negative-aphorisms.txt`; exit cards take `positive-aphorisms.txt`) → `takeSwap()` rebuilds the same cave (seed + depth re-armed as the one-shot overrides). An exit in the same frame wins. Below 2 m the light gutters (pure `LowLight` → `Light.setGutter`); no vignette.
- **Lights:** visibility polygons via `SpatialGrid.raycast` / pure `LightPolygon` into a lightmap `RenderTexture`; each light's stencil mask is a `no-batch` fan `Mesh` (no earcut), and normal play keeps on-screen lights attached (`syncAttachedLights`): an add / remove or a batched geometry change rebuilds the draw list (docs/performance.md). Keep `Light.cullExempt` on the player light and never keep `light.getPolygon()` across frames. **LIDAR:** pure `scanLidar()` contour walk → `LidarCoverage` → retained `GlowChunkPacker` chunks; Sentry Echoes pings (`EdgeRevealLayer`, Modes modifier) share `lidarContainer` but never the coverage (docs/rendering-and-input.md).

## Extending (v0.3)

**Add an entity:** (1) `EntityType` + `EntitiesConfig` preset + a `category*` bit in `PhysicsConfig` and the masks that hit it (walls: the mask in `Level.createLevelEdges`); (2) class extending `BaseEntity` (body logic in `fixedUpdate`, drawing in `update(dt, alpha)` from `renderPose`) + its `ENTITY_FACTORIES` row + `SpawnProps` entry; (3) one `CONTACT_RULES` row per mask-allowed pair (handler or `'ignore'`) + the `CollisionDispatcher` handler (`Player.onPickup` for pickups). If placed in caves: `LevelSkeleton`, `spawnListFromSkeleton`, a `LevelBlueprint` draw (+ `DepthScaling` counts), an `AsciiRoom` legend char. tsc and the guardrails fail until it's complete; `Level` needs no other edit.

**Add a special surface:** a `TileKind` value and its `isSolid()` answer; check tiles only via `isSolid()`, never `=== 1`. Map gen rewrites tiles, so stamp the kind after it, as a new RNG draw at the end of `LevelBlueprint`'s order, then review the golden diffs. Contours, physics, lights and LIDAR follow `isSolid`.

**Add a player ability:** binding in `ActionBindings` → field on `PlayerActions` set in `resolvePlayerActions()` (+ `ActionMapping.test.ts`) → act in `Player.handleInput()`. Side effects go through an injected callback (like `SpawnEnv.fireLidar`) or `LevelContext.services`, not a new manager import in `Player` (only `SkinManager` is imported there, for the skin). A new raw signal goes on `InputSnapshot` and is reset in `InputManager.clearState()`. Input locks apply automatically.

## Gotchas

- **DPR 1 on purpose:** no `resolution`/`autoDensity` in `app.init`; never lower a world filter's `resolution` (PIXI runs the chain at the minimum). Both tested; why: docs/performance.md, docs/rendering-and-input.md.
- **GSAP + PixiPlugin:** never tween a `Light` directly; tween `light.tweenables` (`alpha`, `tint`, `radius`), which `Light.update()` copies back.
- **Deferred physics:** Planck forbids destroying bodies in `step()` or contact callbacks; `PhysicsManager` queues them and `World.update` flushes the queue before every physics step (and once per frame). The exit contact only moves `GameFlow` to `exitPending`; a light out is judged after the steps (`deathPending`).
- **Coordinates:** physics in meters, `Config.PixelsPerMeter` 16. Bodies are centered, sprites top-left: sync with `(body.x - radius) * PPM`.
- **Render order** is `StageLayers.setUpContainersInOrder()`; walls sit above the lightmap to clip it at the contour.
- **Never stroke PIXI arcs** (NaN vertices; some Android GPUs draw lines to the origin). Trace curves as chords (`traceContourLoops`).
- **Seeded RNG order** (`LevelBlueprint`): map → spawn → exits + gates → switches + exit colours → torches → Sentries → Stalkers. Adding or reordering a draw changes every cave.
- **Teardown:** anything a level creates must be destroyed, not only removed via `removeChildren()`; destroys are idempotent (docs/architecture.md).
- **Particle pool cap:** `ParticleEffectManager.playEffect()` can return `null`; handle it.
- **Intro focus:** never focus a control on boot or add the `echoes-intro--nav` class before a keyboard/gamepad nav input (the OG capture would get a ring); `MenuPad.arm()` must run when the menu opens (a held Start would resume instantly).
- **Depth 1 tuning** changes the OG screenshot (docs/build-and-deploy.md).
- **Game feel:** only negative hits (a Stalker's touch) shake, through World's one `onPlayerStung` call; never gate unlocks (docs/gameplay-systems.md).

## Docs

Read before changing that area: [architecture](docs/architecture.md) (World, level build, lifecycle, entities, input, contours, walls), [ui-and-flow](docs/ui-and-flow.md), [audio](docs/audio.md), [gameplay-systems](docs/gameplay-systems.md), [rendering-and-input](docs/rendering-and-input.md) (bloom/CRT, camera, gamepad, LIDAR), [performance](docs/performance.md) (rules, `?debug`, current state, open questions), [build-and-deploy](docs/build-and-deploy.md). Dated readings and benchmark tables live in [perf-history](docs/perf-history.md): not required reading.
