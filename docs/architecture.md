# Architecture

Game loop, `World` and its collaborators, level build and lifecycle, entities and contacts, input, lighting, contours and the wall renderer.
Linked from `CLAUDE.md`, which keeps the short map and the extension checklists; this is the detail behind them.

## Game loop

`World.update`: player input → deferred physics cleanup → 0-5 fixed 60 Hz steps (`FixedStepClock`; each: flush deferred destroys, `Level.fixedUpdate` → `BaseEntity.beginStep`, `world.step(1/60)`) → light-out check (`CaveSession.checkLightOut()`: light as health) → transitions (`TransitionDirector.afterPhysicsStep()`) → entity updates (`Level.update(dt, alpha)`: visuals interpolated between the last two steps) → particles → LIDAR (`LidarManager.onPulseFront` hands the pulse's front to `Level.onPulseFront()`: Stalker hits) → camera (`CameraManager`) → light rendering (`LightRenderPipeline`; then `MaskingSystem.clipToLight()` limits masked play's entity filter to the player light's box) → LIDAR render → post-processing (`PostFx`). The `?debug` overlay laps each stage and samples everything else at 4 Hz.

## World and its collaborators (`core/`)

`World` keeps the loop, input routing, level build wiring and lifecycle coordination, and delegates the rest:

- `CaveSession` (ARCH-8, #155): the cave being played. It holds the current `Level` and `Player`, the depth the cave was built at and its depth-scaling summary, and the per-cave rules: `build()` (the practice room or depth-scaled procedural cave the flow points at, Wander Mode's `withoutStalkers`, the light fade rate, the last seed saved to `SaveProgress`), `destroy()`, `applyWander()` (Wander switched mid-cave), the masked clear reward (`onStalkersCleared`) and `checkLightOut()` after the physics steps. World's `level` lifecycle step calls `build` / `destroy`; World reads `cave.level` / `cave.player` everywhere else.
- `StageLayers`: every container and the render order, the lightmap `RenderTexture` + sprite, masks, window resize (renderer resized per event; lightmap rebuilt at once when the viewport grows, debounced on shrink), and the `?debug` Lights / Layer / Map Reveal toggles.
- `PostFx`: the single `BloomCrtFilter`, the skin filter look, the `?debug` Bloom / CRT / half-full toggles (rendering-and-input.md).
- `TransitionDirector`: the exit and light-out restart sequences on `GameFlow` + `TransitionOverlay`, the cards, music ducking (ui-and-flow.md).
- `SentryReward`: pickup count → HUD progress, map reveal through World's `MapRevealLayer`.
- `WorldDebugProbe`: the `?debug` overlay's counters and game state (performance.md).

Events with more than one possible subscriber use the pure `Emitter<T>` (`on()` returns an unsubscribe; safe to unsubscribe during emit). `World.onLidarFired` / `onInputLockChanged` / `onSentryProgress` are backed by it.

### Container hierarchy

`StageLayers.setUpContainersInOrder()` defines render order. `lightsContainer` is offset to counteract camera movement (viewport-aligned). `wallsContainer` sits **above `lightsContainer`** (below map reveal, LIDAR and entities), so the opaque rock fill clips the lightmap exactly at the physics contour. `entityContainerGroup` wraps the pre/main/post entity layers so masked play's `LightFalloffFilter` (via `MaskingSystem`) fades them as one.

## Level build

Two halves.

- *What the cave is* (pure, `level/LevelBlueprint`): a `ProcGenLevelsConfig` preset is resolved per depth by `DepthScaling.resolveProcGenForDepth`, then `LevelBlueprint.buildProcGenBlueprint(options, seed?, onPhase?)` runs `RandomGenerator` (seeded) → map gen (`MapUtils`: Drunkard's Walk + cellular-automata smoothing) → `CaveContourUtils.buildCaveContours` → placement into a `LevelSkeleton`. Placement keeps every cave solvable with gates as walls: if `GateSolve.isStrictlySolvable` fails (a gate ring seals a tunnel or cages the spawn), the exits and switches are re-rolled from the same pool, up to 10 times; a solvable cave draws nothing extra. `level/CaveSolvability.test.ts` sweeps fixed seeds at depths 1 to 7 with the same solver (`GateSolve.solveGates`).
- Practice rooms: `LevelBlueprint.buildPracticeBlueprint(index, onPhase?)` (gate colour + `practice-N` seed) → `LevelBlueprint.buildAsciiBlueprint(rows, exitColor, seed, onPhase?)`, which parses ASCII (`AsciiRoom`).
- Both return `{ seed, map, openSpaces, skeleton, contours }` (`openSpaces` = open tiles before placement; reachable for procgen, unchecked for ASCII).
- *Making it live* (PIXI/Planck): `LevelFactory.create(blueprint, deps)` → `Level`, which creates all entities and keeps the map as the Stalkers' `NavGrid`. `CaveSession.build()` passes `LevelFactory.markPhase` as `onPhase` for the `?debug` build buckets.
- Tests build caves through the same blueprint functions (`src/testing/caves.ts`); `blueprintGolden.test.ts` pins map, open tiles, skeleton and contours for Depths 1-7 + the Practice rooms.
- A cave grid is a `TileMap` of `TileKind` (`utils/TileKind`, pure). Every wall/open *check* goes through `isSolid()`; map gen still *writes* plain `TileKind.Wall` / `TileKind.Open` (smoothing, tunnel carving and `MapUtils.ensureConnectivity` rewrite tiles), so a new kind must be stamped after map gen or those passes taught to keep it.

## Session flow

`core/GameFlow` (pure, tested) owns one `phase` (`boot` → `playing` ⇄ `menu`; exit: `playing → exitPending → covering → covered → revealing → playing`). Wrong-phase calls return `false` and change nothing. It also owns the practice index, the cave's Sentry count and the one-shot `?seed=` / `?debug&depth=` overrides (`takeSeedOverride()`, `takeDepthOverride()`, both taken by the first procedural cave). `requestExit()` only accepts an exit in `playing`; `acceptsPickups()` (`playing` or `revealing`: physics already steps while the new cave fades in) gates Sentry pickups; `acceptsGameplayEvents()` (`playing`) gates the sting shake, the Stalker's sting and its AI, and the light's fade (`LevelContext.isGameplayActive()`); `requestDeath()` (`playing → deathPending`) starts a light-out restart, whose `takeSwap()` keeps the practice index and re-arms the cave's seed and depth as the one-shot overrides; `isInputLocked()` / `isPhysicsHeld()` drive input and `world.step()`. Card/debug text: `core/FlowLabels`. Details: ui-and-flow.md.

## Level attach / detach (`core/LevelLifecycle`)

- The step order is the exported `LEVEL_STEP_ORDER` (pinned in `LevelLifecycle.test.ts`). World's `buildLevelLifecycle()` supplies one attach/detach pair per name as a `Record<LevelStepName, …>`, so tsc rejects a missing or extra step. Attach runs forward, detach in reverse; `rebuild()` = reset.
- Order: `physics` → `levelEffects` (detach only: lights, map reveal, LIDAR, effects swept) → `stage` (containers, lightmap sprite) → `level` → the `LevelBound` subsystems `collisions`, `camera`, `lightPipeline` → `session` (Sentry target via `SentryReward.beginCave`/`endCave` → `flow.beginCave`/`endCave`).
- Teardown order: subsystems drop their refs before entities die, `level.destroy()` runs before the light/particle sweep, physics flushes queued bodies last.
- A new per-level subsystem implements `LevelBound`, gets a name in `LEVEL_STEP_ORDER` (update its test) and a hook in World.

### Teardown rules

- `Light.destroy()` is idempotent, kills every tween it owns (including the gentle-removal fade) and destroys mask + sprite (never the shared gradient texture).
- `BaseEntity` destroy/gentlyDestroy is idempotent and destroys its sprite (PIXI 8 caches per sprite until `destroyed`), keeping the spritesheet texture.
- `gentlyDestroy()` fades lights/particles before cleanup; `destroy()` is immediate. Both defer physics body removal.
- Anything a level creates must be destroyed, not only removed via `removeChildren()`. `Level.destroy()` calls `wallRenderer.destroy()`; anything new the wall layer creates must be destroyed there too.

## Entities and contacts

- `Level` keeps every entity (player included) in one `EntityRegistry` (pure, `level/EntityRegistry`: insertion-ordered list + per-type index, stable removal, allocation-free `near()`). `Level.update()` is an index loop over the registry; removal is `registry.remove`.
- The skeleton becomes `{ type, position, props }` descriptors via the pure `spawnListFromSkeleton()` (creation order = sprite z-order: exit groups, then the scattered entities in `SCATTERED_ENTITIES` order (torches, Sentries, Stalkers), player last; that pure table also derives the skeleton's lists, their `SpawnProps` and the practice-room glyphs, AGENT-2), each built by `spawnEntity()` through `ENTITY_FACTORIES`.
- Exit groups are tied together only by `BaseEntity.groupId` (also in body userData); `Level.onSwitchPressed(groupId)` removes the group synchronously and returns whether it opened.
- Contacts: `CollisionDispatcher.handleContact` asks the pure `routeContact()` (`core/ContactRouting`, a two-level Map built once from `CONTACT_RULES`, allocation-free) for the handler and passes both bodies' userData in rule order.
- **`LevelContext`** (what entities and systems get): `getLightCollision`, `getPhysicsWorld`, `raycastWalls(origin, direction, maxT, out?)`, `getPlayerPosition()` (live, don't keep), `entitiesNear(center, radius, out, type?)`, `isGameplayActive()` and `services` (`lights`, `particles`, `audio`, `skins`, injected by World). The Stalker reads `raycastWalls`, `getPlayerPosition` and `isGameplayActive`, the Player `isGameplayActive` (the light's fade) and `services.skins`. The managers are still global singletons, but level code reaches them only through `services` (ARCH-5, #155): `BaseEntity` keeps them (register in the constructor, remove on destroy), `CollisionDispatcher` reads its attached level's (pickup SFX and bursts), `Level` its own (Stalker hit / kill, gate dissolve). `architecture.test.ts` fails on any `.instance` read under `entities/`, in `Level` or in `CollisionDispatcher`.
- **Config-driven creation:** each entity's look lives in a hand-editable JSON file, `src/config/entities/<type>.json` (#191: sprite frame, size, tint, light, particle effect by name, body material and collision shapes: circles, boxes, convex polygons), validated by the pure `parseEntityLook` (`EntityLooks`). `EntitiesConfig.ts` turns each into a preset, adding what stays in code (`ENTITY_BODY_RULES`: body type, sensor, collision category / mask), consumed by `BaseEntity.buildSprite()/centerOf()/buildBody()`. Sprites are center-anchored at `centerOf()`, like the body, light, Stalker halo and particles (#137): moving entities draw at `renderPose(alpha) * PPM` with no radius offset, so rotation spins the sprite in place and `sprite.x/y` (read by `CameraManager`, `World.updateFromInput` for the pointer stop zone, `WorldDebugProbe`, `EntityUtils.syncEffectToSprite`) is the center. `Config.<Entity>` sizes and tints are read from the same files. New particle kinds: `particles/types.ts` + `ParticleEffectsConfig`.
- **Config barrel:** `Config.ts` assembles the domain configs (`CameraConfig`, `PhysicsConfig`, etc.) into `Config.X`. Code imports `{ Config }`; a subsystem needing one domain may import its file directly.

## Input → intent

`InputManager` collects raw device state (mouse, touch, keyboard, Gamepad API) into an `InputSnapshot`. `ActionMapping.resolvePlayerActions()` turns it into a device-independent `PlayerActions` (`moveVector`, `attractorScreenPos`, `swipeVelocityPx`, `fireLidar`, ...); bindings live in `ActionBindings`. `World.updateFromInput` hands them to `Player.handleInput()` after the `flow.isInputLocked()` guard. Input only records a steering command (unit direction + intensity, cleared every input frame). `Player.fixedUpdate` applies it on every physics step through `applyDirectionalForce(direction, intensity)`: the velocity re-aim and cap, then a constant `movementForce` (never scaled by dt: `world.step` already integrates it). Planck clears forces after each step, which is why it is re-applied per step. Physics steps at a fixed 60 Hz, so every display rate integrates the same steps. One-shot velocity writes (swipe, pointer-release stop) stay immediate. Player never knows the device. Gamepad, zoom and focus-loss details: rendering-and-input.md.

LIDAR firing (Space, double-tap, gamepad A/RB) is the pattern for abilities with side effects: `Player` calls its `onFireLidar(origin)` callback, wired in the `Player` factory via `SpawnEnv.fireLidar` to `LidarManager.fire`, so Player doesn't import LidarManager.

## Lighting

Each light raycasts against the contour edge segments to build a visibility polygon. `DynamicLight` (player/Sentry) rebuilds whenever its position or radius changed (culled off-screen; keep `Light.cullExempt` on the player light; an unchanged pose keeps last frame's polygon and skips the mask upload, `samePolygonPose`, #151); `StaticLight` computes once (dirty flag). All lights render via `LightRenderPipeline` to an offscreen `RenderTexture`, composited by the lightmap sprite as the world's first draw (normal blend: over the cleared target it equals the old additive one). `LightManager.getAllLights()` returns one shared array, rebuilt only on add / remove, and `Light.getPosition()` the light's own (never mutated in place) point: neither is a copy, so do not keep or mutate them. GSAP drives flicker/colour on the `tweenables` proxy. Polygon math is pure (`LightPolygon`); `LightUtils` is the PIXI render side. Shadow edges are exact: rays at silhouette corners join the fixed rays (`buildExactLightPolygon`, performance.md). Lights take `LightCollisionData` (`{ segments, grid, next }`), the LIDAR a `LidarSurface` that wraps it, never a bare `Segment[]`; never keep `light.getPolygon()` across frames. Internals: performance.md; benchmark numbers: perf-history.md.

## LIDAR

`Level` builds a pure `LidarSurface` once. Each pulse runs the pure `scanLidar()` once (`SpatialGrid.raycast`, then a walk along the contour loop between neighbouring hits), producing arc-length stretches; the pure `LidarWavefront` times them; `LidarCoverage` keeps only never-revealed wall (first colour wins); `traceGlow` turns them once into quads of one retained `GlowMesh` (#152; `?debug` A/B: stroked `GlowChunkPacker` chunks), all cleared in `LidarManager.reset()`. `LidarManager.revealArea()` (a Stalker's death) feeds the same coverage from a circle instead of a scan. Full pipeline: rendering-and-input.md; scan internals and quality numbers: performance.md; benchmarks: perf-history.md.

## Cave contours

`utils/CaveContourUtils.buildCaveContours(grid, {tileSize, cornerRadius, chordsPerQuarter})` is pure and returns `{ loops, edges, stats }`: closed `loops` (`pieces` of `line`/`arc` + tessellated `vertices`) and `edges`, plain `Segment`s (`{a, b}` points, no Planck, read-only) fed straight to `createLightCollisionData`. The LIDAR walks `loops` / `edges` by arc length, and the Stalker's wall checks raycast `edges` (`NavGrid.lineClear`), so nothing maps an edge back to its piece (the edge → piece index kept for AI wall feelers in #53 was removed in #95).

Wall is always on the right of travel (y-down); out-of-bounds counts as wall. Tuned via `Config.Contour`. `Level` uses the contours for **physics** (`PhysicsUtils.createChainsBodyFromLoops`), **lights**, **LIDAR**, the **wall renderer** and the **Sentry map reveal** (`traceContourLoops(getContourLoops())`). `?debug` buttons: Wireframe and Wall Rim (`Level.applyDebugGeometryVisibility()`, also run on every level build so a new cave keeps them).

## Rounded wall renderer

`level/CaveWallRenderer` draws the static rock fill per level into `wallsContainer` (see Container hierarchy): the regions from the pure `level/WallRegions.buildWallRegions` go through PIXI's `earcut` once, the pure `level/WallChunks.chunkWallTriangles` clips the triangles to a 256 px grid (`Config.WallRender.chunkSizePx`; the padded margin falls into open-ended border cells), and each chunk is one no-batch `Mesh`; `Level.cullWalls()` (World, after the camera update) sets `renderable` off for chunks outside the view (`?debug`: `walls N drawn / M chunks`; #151); the rim Graphics strokes the true `pieces`, built lazily. `Config.WallRender.fillColor` stays `0x000000` to keep pure-black darks. History: perf-history.md.
