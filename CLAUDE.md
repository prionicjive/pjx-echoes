# CLAUDE.md

2D exploration game: TypeScript, PIXI.js v8, Planck.js, GSAP. The player navigates procedurally generated cave mazes with raycasted lighting and physics movement. Live at https://pjx-echoes.vercel.app/

## Commands

```
npm run dev          # Vite dev server (http://localhost:5173)
npm run check        # tsc --noEmit && vitest run && npm run knip && vite build (run before pushing; CI runs it too)
npm test             # Vitest, single run (pure Node, ~3s)
npm run test:watch   # Vitest watch mode
npm run build        # tsc && vite build
npm run preview      # Preview production build
npm run generate:og  # Regenerate public/og-image.png (see docs/build-and-deploy.md)
npm run knip         # Unused files/exports/deps; any finding fails (part of check). Class members are not covered, so grep before deleting
```

URL param `?seed=<string>` forces the first level's seed. `/?leakcheck` (dev) logs leak metrics (docs/performance.md).
`/?perf` (any build, incl. production) shows a profiling overlay: per-stage CPU timings, counters, level-build breakdown, tappable Bloom / CRT / Lights / lightmap-scale toggles. Zero cost without the param (`PerfOverlay.current` is null); see docs/performance.md.

## Tests

Vitest, Node, `src/**/*.test.ts` colocated (type-checked by `tsc`, never bundled). Pure logic only: no PIXI renderer, Planck stepping, DOM or audio. `src/testing/` has test-only helpers (cave builder, blocky edges, reference raycasts, color/math); production code never imports it, and code only tests use belongs there, not in `utils/`. Golden pins are inline snapshots: if generation changes on purpose, review the diff and run `npx vitest run -u`. The Depth 1 guardrail test failing means re-verify `OG_SEED` in `scripts/generate-og.mjs`. Extract pure logic from PIXI-heavy modules (see `level/AsciiRoom.ts`) instead of mocking PIXI.

**Guardrail tests** (`src/testing/`, helper `sourceGraph.ts`): `architecture.test.ts` (pure modules must not reach pixi/planck/gsap/howler/window/document; only `AudioManager` imports howler), `configInvariants.test.ts` (filter resolution 1, contiguous bloom kernels, CRT noise, `.mp3` first, skin ΔE, mask symmetry, light budget), `docRefs.test.ts` (backticked symbols in CLAUDE.md/docs must exist in `src/`; external names go in its `ALLOWLIST`). `noImplicitOverride` is on: use `override`.

## Layout

`src/config/` (domain configs, re-exported as `Config`), `core/` (Game, World, GameFlow, camera, lighting pipeline, overlays), `entities/`, `level/`, `lidar/`, `light/`, `particles/`, `physics/`, `input/`, `audio/`, `storage/`, `utils/` (incl. `MapUtils`, `CaveContourUtils`), `dev/` (dev-only, e.g. leak check). `particleEffectPreviewer/` is a separate Vite entry (`public/particles.html`).

## Architecture

**Game loop** (`World.update`): debug input (`DebugOverlay`) → player input → deferred physics cleanup → `world.step()` → entity updates → particles → LIDAR → camera (`CameraManager`) → light rendering (`LightRenderPipeline`) → player view mask (`MaskingSystem`) → LIDAR render → post-processing → debug text.

**Level build:** two halves. *What the cave is* (pure, `level/LevelBlueprint`): `ProcGenLevelsConfig` preset resolved per depth by `DepthScaling.resolveProcGenForDepth` → `LevelBlueprint.buildProcGenBlueprint(options, seed?, onPhase?)`: `RandomGenerator` (seeded) → map gen (`MapUtils`: Drunkard's Walk + cellular-automata smoothing) → `CaveContourUtils.buildCaveContours` → placement into a `LevelSkeleton`. Practice rooms: `LevelBlueprint.buildPracticeBlueprint(index, onPhase?)` (gate colour + `practice-N` seed) → `LevelBlueprint.buildAsciiBlueprint(rows, exitColor, seed, onPhase?)`, which parses ASCII (`AsciiRoom`). Both return `{ seed, map, openSpaces, skeleton, contours }` (`openSpaces` = open tiles before placement; reachable for procgen, unchecked for ASCII). *Making it live* (PIXI/Planck): `LevelFactory.create(blueprint, deps)` → `Level` (creates all entities); `World.buildLevel()` passes `LevelFactory.markPhase` as `onPhase` for the `?perf` build buckets. Tests build caves through the same blueprint functions (`src/testing/caves.ts`); `blueprintGolden.test.ts` pins map, open tiles, skeleton and contours for depths 1-7 + the Practice rooms.

**Session flow (`core/GameFlow`, pure, tested):** one `phase` (`boot` → `playing` ⇄ `menu`; exit: `playing → exitPending → covering → covered → revealing → playing`). Wrong-phase calls return `false`, changing nothing. It also owns the practice index, the cave's Sentry count and the one-shot `?seed=` override. `acceptsGameplayEvents()` gates exits, Sentry pickups and the Anti shake; `isInputLocked()` / `isPhysicsHeld()` drive input and `world.step()`. Card/debug text: `core/FlowLabels`. New session state goes here, not in World (docs/ui-and-flow.md).

**Level attach/detach (`core/LevelLifecycle`):** World's `buildLevelLifecycle()` is the single ordered list of level-bound steps; attach runs forward, detach in reverse, `rebuild()` = reset. Order: `physics` → `levelEffects` (detach only: lights, map reveal, LIDAR, effects swept) → `stage` (containers, debug text, lightmap sprite) → `level` → `LevelBound` subsystems `collisions`, `camera`, `masking`, `lightPipeline`, `debugOverlay` → `session` (Sentry target via `flow.beginCave`/`endCave`). Teardown: subsystems drop refs before entities die, `level.destroy()` runs before the light/particle sweep, physics flushes queued bodies last. New per-level subsystems implement `LevelBound` and get a step in that list.

**Teardown rules:** `Light.destroy()` is idempotent, kills every tween it owns (incl. the gentle-removal fade) and destroys mask + sprite (never the shared gradient texture). `BaseEntity` destroy/gentlyDestroy is idempotent and destroys its sprite (PIXI 8 caches per sprite until `destroyed`), keeping the spritesheet texture. Anything a level creates must be destroyed, not only removed via `removeChildren()`.

**Input → intent:** `InputManager` collects raw device state (mouse, touch, keyboard, Gamepad API). `ActionMapping.resolvePlayerActions()` turns an `InputSnapshot` into a device-independent `PlayerActions` (`moveVector`, `attractorScreenPos`, `swipeVelocityPx`, `fireLidar`, ...). Bindings live in `ActionBindings`. `World.updateFromInput` hands them to `Player.handleInput()`; all movement funnels through `applyDirectionalForce(direction, intensity)`, which applies a constant `movementForce` per frame (never scaled by dt: `world.step(dt)` already integrates it, so acceleration matches at 30-144 Hz; no fixed timestep). Player never knows the device.

**Lighting:** Each light raycasts against the contour edge segments to build a visibility polygon. `DynamicLight` (player/sentry) rebuilds every frame (culled off-screen; keep `Light.cullExempt` on the player light); `StaticLight` computes once (dirty flag). All lights render via `LightRenderPipeline` to an offscreen additive `RenderTexture`. GSAP drives flicker/color on the `tweenables` proxy (see the GSAP gotcha). Polygon math is pure (`LightPolygon`); `LightUtils` is the PIXI render side. Lights and LIDAR take `LightCollisionData` (`{ segments, grid }`), never a bare `Segment[]`; never keep `light.getPolygon()` across frames (docs/performance.md).

**LIDAR:** `fireLidar` (Space, double-tap, gamepad A/RB) makes `Player` call its `onFireLidar(origin)` callback (wired in the `Player` factory via `SpawnEnv.fireLidar` to `LidarManager.fire`), so Player doesn't import LidarManager. Rays are cast once per pulse by the pure `scanLidar()` (`lidar/LidarScan`: `SpatialGrid.raycast`, hits grouped by edge index; golden-pinned); `LidarPulse` only times the expanding arc, which activates `EdgeGlowSegments` that outlive the pulse. With `LidarConfig.glowDuration` 0 (shipped) each glow is stroked once into a chunked, retained Graphics (`GlowChunkPacker`, `glowChunkSegments` per chunk; only the newest chunk is rebuilt) and destroyed in `LidarManager.reset()`; a positive duration falls back to re-stroking fading glows every frame.

**Cave contours:** `utils/CaveContourUtils.buildCaveContours(grid, {tileSize, cornerRadius, chordsPerQuarter})` is pure and returns `{ loops, edges, pieces, edgePiece, stats }`: closed `loops` (`pieces` of `line`/`arc` + tessellated `vertices`) and `edges`, plain `Segment`s (`{a, b}` points, no Planck, read-only) fed straight to `createLightCollisionData`. `pieces[edgePiece[e]]` maps an edge index (e.g. a `SpatialGrid.raycast` hit) back to its piece, which carries `loop`, `edgeStart`, `edgeCount`. No production code reads `pieces` / `edgePiece` / those fields yet (only tests): they are kept on purpose, ahead of the contour LIDAR overhaul that maps `scanLidar()` hits to pieces (docs/rendering-and-input.md), so they are not "test-only code" to move to `src/testing/`. Wall is always on the right of travel (y-down); out-of-bounds counts as wall. Tuned via `Config.Contour`. `LevelBlueprint` builds them for procgen and Practice rooms; `Level` uses them for **physics** (`PhysicsUtils.createChainsBodyFromLoops`), **lights**, **LIDAR**, the **wall renderer** and the **Sentry map reveal** (`traceContourLoops(getContourLoops())`). Debug keys: `5` contour wireframe, `2` wall rim (`Level.applyDebugGeometryVisibility()`).

**Rounded wall renderer:** `level/CaveWallRenderer` draws one static `PIXI.Graphics` per level into `wallsContainer`, which sits **above `lightsContainer`** (below map reveal, LIDAR, entities) so the opaque rock fill clips the lightmap exactly at the physics contour. Fill comes from the pure `level/WallRegions.buildWallRegions`; the rim Graphics strokes the true `pieces`, built lazily. `Config.WallRender.fillColor` stays `0x000000` to keep pure-black darks. **Teardown contract:** `Level.destroy()` calls `wallRenderer.destroy()`; anything new the wall layer creates must be destroyed there too.

## Subsystem docs

Read before changing that area:
- [docs/ui-and-flow.md](docs/ui-and-flow.md): intro, HUD, practice mode, skins, transitions
- [docs/audio.md](docs/audio.md): AudioManager, autoplay unlock, mute, ducking
- [docs/gameplay-systems.md](docs/gameplay-systems.md): depth scaling, Sentry map reveal, game feel (bursts, shake)
- [docs/rendering-and-input.md](docs/rendering-and-input.md): bloom/CRT, camera zoom, gamepad, LIDAR pipeline + contour overhaul requirements
- [docs/performance.md](docs/performance.md): DPR 1, raycast internals + benchmarks, contour history, leak check
- [docs/build-and-deploy.md](docs/build-and-deploy.md): PWA/offline, OG image

Changing Depth 1's tuning changes the OG screenshot (build-and-deploy).

## Gotchas

- **Never lower `resolution` on a world filter:** PIXI renders the whole `worldContainer.filters` chain at the *minimum* `resolution` of all its filters (even disabled ones), so a half-res bloom softens the entire world and makes it shimmer when the camera moves. Keep filter `resolution` at 1. CRT `noise` is added to every pixel including black, so keep it low (0.087) to keep darks crisp.
- **Canvas is DPR 1 on purpose:** `app.init` sets no `resolution`/`autoDensity`. Don't add them (docs/performance.md).
- **Config barrel pattern:** `Config.ts` assembles the domain configs (`CameraConfig`, `PhysicsConfig`, etc.) into `Config.X`. Code imports `{ Config }`; a subsystem needing one domain may import its file directly.
- **Config-driven entity creation:** `EntitiesConfig.ts` maps each `EntityType` to a preset (sprite, body, collision mask, light, particle effect) consumed by `BaseEntity.buildSprite()/centerOf()/buildBody()`. **Adding an entity type (interim checklist, pre entity-registry):** (1) `EntityType` in `entities/types.ts`; (2) `EntitiesConfig` preset + a `category*` bit in `PhysicsConfig` and the masks that should hit it; (3) class extending `BaseEntity`; (4) `LevelSkeleton` positions; (5) placement in `LevelBlueprint` (+ `ProcGenLevelsConfig` / `DepthScaling` counts); (6) `AsciiRoom` legend char (+ `PracticeConfig` docs); (7) `Level`: array, create, update, remove switch, `destroy`; (8) `CollisionDispatcher` (and `Player.onPickup` for pickups); (9) `light/types.ts` + `LightsConfig`, `particles/types.ts` + `ParticleEffectsConfig`.
- **Deferred physics destruction:** Planck.js forbids destroying bodies during `step()` or contact callbacks. `PhysicsManager` queues bodies and destroys them at the start of the next frame. Level reset is also deferred: the exit contact only moves `GameFlow` to `exitPending`.
- **Coordinate system:** Physics in meters. Rendering multiplies by `Config.PixelsPerMeter` (16). All entity sizes/positions are in meters; only sprite placement uses pixels. Planck bodies are centered; PIXI sprites originate top-left, so position sync subtracts the radius/half-width first (`(body.x - radius) * PPM`).
- **Singleton managers:** `LightManager.instance` and `ParticleEffectManager.instance` are global registries. Entities register/unregister in their constructor/destroy methods.
- **Game feel:** durations/intensities in `Config.GameFeel`, burst looks in `ParticleEffectsConfig`. Only negative Anti hits shake, never gate unlocks. Conventions: docs/gameplay-systems.md.
- **Particle pool cap:** `ParticleEffectManager.playEffect()` returns `ParticleEffect | null`. It returns `null` (with a console warning) when the pool for a given effect type is at `MAX_POOL_SIZE`. Callers must handle the null case.
- **Container hierarchy matters:** `World.setUpContainersInOrder()` defines render order. `lightsContainer` position is offset to counteract camera movement (viewport-aligned). `entityContainerGroup` wraps pre/main/post entity layers for unified player-view masking.
- **Seeded RNG:** `RandomGenerator` wraps `seedrandom`. All procedural generation (map, entity placement, exits, gates, switches) flows through it for reproducibility. Consumption order is map → spawn → exits + gates → switches + exit colours → torches → antis → Sentries (`LevelBlueprint`); adding, removing or reordering a draw changes every cave and fails the golden pins.
- **Tile kinds:** a cave grid is a `TileMap` of `TileKind` (`TileKind.Open` 0, `TileKind.Wall` 1; `utils/TileKind`, pure). Decide wall vs open only with `isSolid()`, never `=== 1` / `!== 0`, so every wall/open *check* (map gen, contour tracing, ASCII parsing, test helpers) picks up a new kind from `isSolid` alone. Map gen still *writes* plain `TileKind.Wall` / `TileKind.Open` (smoothing, tunnel carving and `MapUtils.ensureConnectivity` rewrite tiles), so a new kind must be stamped after map gen or those passes taught to keep it.
- **Gentle vs instant destroy:** `gentlyDestroy()` fades lights/particles before cleanup; `destroy()` is immediate. Both defer physics body removal.
- **Never stroke PIXI arcs:** it puts NaN vertices into the stroke geometry. Desktop and iPad GPUs drop them silently, but some Android phones draw lines to the origin (the map-reveal artifact). Trace curves as chords (`traceContourLoops` does; `PathSink` deliberately has no `arc`).
- **GSAP + PixiPlugin conflict:** Never tween a `Light` instance directly with GSAP. PixiPlugin intercepts `alpha` and `tint` on PIXI display objects. All light tweens must target the `tweenables` proxy object on the `Light` instance (`light.tweenables.alpha`, `light.tweenables.tint`, `light.tweenables.radius`), which `Light.update()` copies back each frame.
