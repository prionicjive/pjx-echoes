# CLAUDE.md

Guidance for Claude Code (claude.ai/code) in this repo.

2D exploration game: TypeScript, PIXI.js v8, Planck.js, GSAP. The player navigates procedurally generated cave mazes with raycasted lighting and physics movement. Live at https://pjx-echoes.vercel.app/

## Commands

```
npm run dev          # Vite dev server (http://localhost:5173)
npm run check        # tsc --noEmit && npm test && npm run build (run before pushing; CI runs it too)
npm test             # Vitest, single run (pure Node, ~3s)
npm run test:watch   # Vitest watch mode
npm run build        # tsc && vite build
npm run preview      # Preview production build
npm run generate:og  # Regenerate public/og-image.png (see docs/build-and-deploy.md)
```

URL param `?seed=<string>` forces the first level's seed.

## Tests

Vitest, Node environment, `src/**/*.test.ts` colocated with the code (type-checked by `tsc`, never bundled). Pure logic only: no PIXI renderer, Planck stepping, DOM or audio. `src/testing/` holds test helpers (cave builder). Golden pins are inline snapshots: if generation changes on purpose, review the diff and run `npx vitest run -u`. The Depth 1 guardrail test fails when Depth 1 tuning changes: re-verify `OG_SEED` in `scripts/generate-og.mjs`. Extract pure parsing out of PIXI-heavy modules (see `level/AsciiRoom.ts`) rather than mocking PIXI.

## Layout

`src/config/` (domain configs, re-exported as `Config` by `Config.ts`), `core/` (Game, World orchestrator, camera, lighting pipeline, overlays), `entities/`, `level/`, `lidar/`, `light/`, `particles/`, `physics/`, `input/`, `audio/`, `storage/`, `utils/`. `particleEffectPreviewer/` is a separate Vite entry (`public/particles.html`).

## Architecture

**Game loop** (`World.update`): debug input (`DebugOverlay`) → player input → deferred physics cleanup → `world.step()` → entity updates → particles → LIDAR → camera (`CameraManager`) → light rendering (`LightRenderPipeline`) → player view mask (`MaskingSystem`) → LIDAR render → post-processing → debug text.

**Level lifecycle:** `ProcGenLevelsConfig` preset, resolved for the current depth by `DepthScaling.resolveProcGenForDepth` (see docs/gameplay-systems.md) → `RandomGenerator` (seeded) → map gen (Drunkard's Walk or Cellular Automata) → edge merging → `LevelSkeleton` (blueprint) → `Level` (creates all entities). On exit contact, `pendingReset` flag defers full teardown + rebuild to after `world.step()`.

**Input → intent:** `InputManager` collects raw device state (mouse, touch, keyboard, Gamepad API). `ActionMapping.resolvePlayerActions()` turns an `InputSnapshot` into a device-independent `PlayerActions` (`moveVector`, `attractorScreenPos`, `swipeVelocityPx`, `pointerReleasedScreenPos`, `fireLidar`). Key/button bindings live in `ActionBindings` (edit there to remap). `World.updateFromInput` passes the actions to `Player.handleInput()`, a small dispatcher over `handleLidar`, `handleAttractorMove`, `handleSwipe`, `handlePointerRelease` and `handleDirectionalMove`. All movement funnels through `applyDirectionalForce(direction, intensity, deltaTime)`. Player never knows which device produced an action.

**Lighting:** Each light raycasts against the contour edge segments (via the spatial grid, see below) to build a visibility polygon. `DynamicLight` (player/sentry) rebuilds every frame; `StaticLight` computes once and uses a dirty flag to skip redundant redraws. All lights render via `LightRenderPipeline` to an offscreen `RenderTexture` with additive blending. GSAP tweens drive flicker/color oscillation — tweened directly on the `Light` instance properties (`radius`, `alpha`, `tint`) via a `tweenables` proxy object (see GSAP note below).

**LIDAR:** The `fireLidar` action (Space, double-tap, gamepad A/RB) makes `Player` call its `onFireLidar(origin)` callback (wired in `Level.createPlayer` to `LidarManager.fire`), so Player doesn't import LidarManager. Rays are cast once at construction; an expanding arc activates `EdgeGlowSegments` as the wavefront reaches them. Glows persist independently of the pulse.

**Cave contours (Audits 1.5 + 1.6, live):** `utils/CaveContourUtils.buildCaveContours(grid, {tileSize, cornerRadius, chordsPerQuarter})` is pure (no PIXI/Planck/DOM) and returns `{ loops, edges, stats }`: closed `loops` (`pieces` of `line`/`arc`, plus tessellated `vertices` in travel order) and plain `{a,b}` `edges` (convert with `ContourAdapters.toPlanckSegments`). Wall is always on the right of travel (y-down); out-of-bounds counts as wall so borders close; saddles turn left; collinear runs merge. Tuned via `Config.Contour` (`cornerRadius` 0.4 of a tile, max 0.5; `chordsPerQuarter` 4, so every vertex turns <= 22.5 degrees). `LevelUtils` builds contours for procgen and Practice rooms and hands them to `Level`, where they drive **physics** (`PhysicsUtils.createChainsBodyFromLoops`: one closed Planck chain per loop, no O(n^2) re-grouping), **lights**, **LIDAR**, the **Sentry map reveal** and `getEdgesList()`. About 5x the blocky segment count (Depth 6: 1,168 -> 5,850). The blocky `MapUtils.createMergedEdgesFromTilemap` list survives only for the key-`2` debug wireframe and tests; tile sprites are still blocky until the wall-rendering ticket, so they overlap the smooth physics edges. Debug: key `5` toggles the contour wireframe (cyan, yellow dots at piece joints), independent of key `2`; `Level.applyDebugGeometryVisibility()` owns the visibility.

**Raycast pipeline (spatial grid + zero-alloc + culling):** lights and LIDAR take a `LightCollisionData` (`{ segments, grid }`, from `Level.getLightCollision()` / `LevelContext`), never a bare `Segment[]`. `utils/SpatialGrid` is a pure uniform grid (4 m cells, CSR layout, `Int32Array` stamp dedup, exact-AABB result, no per-query allocation) built once per level; `gatherNearbySegments(data, bounds, scratchArray)` fills a per-light scratch array and returns the count (`grid: null` falls back to a linear filter, used for benchmarking). `LightUtils.buildLightPolygon(ox, oy, segs, count, numRays, radius, out: Float32Array)` writes a radial vertex fan `[x0,y0,x1,y1,...]` (ascending fixed angles, cached cos/sin table) into the light's own buffer: read it with `light.getPolygon()` -> `{ buffer, count }` and never keep it across frames. Its inner ray/segment test is an inlined copy of `CollisionUtils.raySegmentT` (calling it was ~1.7x slower; parity is tested). **Culling:** `LightManager.update(view)` passes the visible world rect in meters (`viewBoundsFromPixels`, viewport / zoom, so it holds at 0.6x-2.0x) to `DynamicLight.update`, which skips the raycast when its current-radius circle (+1 m) misses the view (`light.culled`, debug line shows the count). Culled lights keep their stale polygon, so anything reading polygons of non-player lights must apply the same in-view check. `Light.cullExempt` is set on the player light (MaskingSystem and player-view mode depend on it); don't clear it. StaticLights compute once and are not culled.

**Raycast benchmark (Depth 6, 21 dynamic lights = player + 20 Sentries, desktop Node, ms per frame of polygon building; `BENCH=1 npx vitest run src/testing/raycastBench.test.ts`):** old allocating path on blocky edges 0.75; zero-alloc on blocky 0.48; rounded edges without grid 1.99 (41 segs tested per light vs 9); rounded with grid 1.38; rounded + grid + culling 0.33 at 1.0x, 0.61 at 0.6x, 0.32 at 2.0x (6-9 of 21 lights raycast). Takeaways: the 4.4x segment growth is what costs time, the grid trims the nearby-segment search (~30%), and culling is the biggest win. The earlier "spatial index not worth it" conclusion applied to blocky caves (~1.2k segments) and no longer holds. LIDAR on rounded edges: ~4.6 ms per pulse construction (vs ~1.1 blocky), 43 glow groups vs 9: a one-off cost on the fire frame, watch it on slow tablets.

## Subsystem docs

Read the relevant one before changing that area:

- [docs/ui-and-flow.md](docs/ui-and-flow.md): intro screen, HUD, practice mode, skins and persistence, level transitions
- [docs/audio.md](docs/audio.md): AudioManager, autoplay unlock, mute, ducking
- [docs/gameplay-systems.md](docs/gameplay-systems.md): depth scaling, Sentry map reveal, game-feel juice
- [docs/rendering-and-input.md](docs/rendering-and-input.md): bloom/CRT, camera zoom, gamepad
- [docs/build-and-deploy.md](docs/build-and-deploy.md): PWA/offline, OG image automation

Changing Depth 1's tuning changes the OG screenshot (see build-and-deploy).

## Gotchas

- **Never lower `resolution` on a world filter:** PIXI renders the whole `worldContainer.filters` chain at the *minimum* `resolution` of all its filters (even disabled ones), so a half-res bloom softens the entire world and makes it shimmer when the camera moves. Keep filter `resolution` at 1. CRT `noise` is added to every pixel including black, so keep it low (0.087) to keep darks crisp.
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
