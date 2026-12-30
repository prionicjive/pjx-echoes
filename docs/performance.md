# Performance notes

Rendering resolution, raycast internals, the dev leak check, the `?debug` overlay, where the frame time goes today and
the open performance questions. Dated readings, benchmark tables and history: `perf-history.md` (not required reading).
Linked from `CLAUDE.md`; read before changing lights, LIDAR, contours or the render setup.

## Rendering resolution (deliberate DPR 1)

- `Game.init` calls `app.init({ width, height, backgroundColor })` with **no `resolution` and no `autoDensity`**.
- The canvas therefore renders at devicePixelRatio 1 on every device, by design.
- Do not "fix" this by adding `resolution: devicePixelRatio` or `autoDensity: true`.
  It is a deliberate choice: higher density scales the fill cost of the lightmap and the bloom/CRT filter chain, and changes the tuned look.
- Related rule: never lower `resolution` on a world filter (why: the Bloom/CRT section of `rendering-and-input.md`). `configInvariants.test.ts` enforces both rules.
- The particle editor (`particleEffectPreviewer/`) uses the same init.

## Raycast pipeline internals

- Lights take a `LightCollisionData` (`{ segments, grid }`) from `Level.getLightCollision()` / `LevelContext`, never a bare `Segment[]`. The LIDAR takes a `LidarSurface` (`lidar/LidarSurface`), which wraps that same collision data with the loop topology (`Level` builds it once).
- `Segment` is plain `{ a: Point; b: Point }` (no Planck). `Level` hands `contours.edges` to `createLightCollisionData` as-is (no copy), so segments share point objects with the contour pieces: read-only.
- `utils/SpatialGrid` is a pure uniform grid:
  - 4 m cells, CSR layout, endpoints packed in a `Float64Array`, `Int32Array` stamp dedup, exact-AABB result.
  - No per-query allocation; built once per level.
  - `queryIndices(bounds, out: number[])` writes segment indices; `query(bounds, out: Segment[])` maps those to segments (same set and order).
  - `raycast(ox, oy, dx, dy, maxT, out?)` returns the closest hit `{ t, index }` or null. Unit direction, the same hit test as `CollisionUtils.raySegmentT` (inlined, ~1.9x faster than calling it; `t` is bit-identical), `t <= maxT`, exact ties go to the lowest index. Pass `out` for allocation-free loops.
  - It walks cells along the ray (DDA, boundaries recomputed from the origin) and stops once the best hit is closer than the next cell boundary by more than `RAY_EPS`. Where the ray crosses a cell corner it also scans both side cells: walls sit exactly on cell boundaries and a corner point belongs to the higher-index cell, which a plain DDA can skip. Origins outside the grid are clipped in.
  - Parity: `SpatialGrid.raycast.test.ts` fires 10,000 seeded rays per cave (Depths 1, 3, 6, plus other cell sizes and blocky geometry) against `bruteForceRaycast` and requires the same index and `t`.
- `gatherNearbySegments(data, bounds, scratchArray)` fills a per-light scratch array and returns the count.
  `grid: null` falls back to a linear filter (used for benchmarking).
- `buildLightPolygon(ox, oy, segs, count, numRays, radius, out: Float32Array)` (pure `utils/LightPolygon`; the PIXI side stays in `LightUtils`):
  - Writes a radial vertex fan `[x0,y0,x1,y1,...]` (ascending fixed angles, `getRayDirections` cos/sin table) into the light's own buffer.
  - Read it with `light.getPolygon()` -> `{ buffer, count }`; never keep it across frames.
  - Its inner ray/segment test is an inlined variant of `CollisionUtils.raySegmentT` (calling it was ~1.7x slower). Not bit-identical: it multiplies by `1/cross`; tests check it against `findClosestIntersection` to 1e-4.
  - A hit exactly at the radius doesn't count (`t < closest`), unlike `raycast` (`t <= maxT`). Don't unify them; that moves shadow edges.
- `buildExactLightPolygon(..., out, scratch, next)` (the default for every light since the v0.7.0 playtest, where shadows felt "a little choppy" on desktop): the same fixed rays plus two rays 1e-4 rad either side of every silhouette corner within the radius, merged in ascending angle. With fixed rays alone a shadow edge falls between two rays (up to 1° off for the player, 2° for Sentries: 12 to 21 cm at their radii, 3 to 6 screen px at masked zoom) and steps from ray to ray as the light moves; a corner ray pins it to the corner. A corner counts as a silhouette when both of its walls lie on the same side of the ray to it (pure `isSilhouette`, using `LightCollisionData.next`, the contour continuation from `segmentJoins`; contour loops run head to tail, so every edge has one). Cost on the bench caves (Depths 2 and 6, all lights unculled, Node): at most 24 to 26 extra rays per light (about 10 on average), raycast time within noise of the fixed rays (0.90 → 0.94 to 1.07 ms per frame for 10 lights at Depth 6). Every polygon buffer and mask fan has `lightPolygonCapacity(numRays)` = numRays + `MAX_CORNER_RAYS` (96) slots; `writeLightFanPositions` fills the unused ones with the first vertex, so the fan still closes and the spare triangles are empty. `?debug` Shadows A/B (`lightFixedRays`): fixed rays only, live for moving lights, from the next cave for static ones.
- Particles (#106): each `ParticleEffect` is a `ParticleContainer` of PIXI `Particle`s (one texture per effect, position / size / color uploaded every frame) holding only its live particles, in emission order. The stage is one render group, so every `Sprite` `visible` flip on an emit or death used to rebuild its whole draw list once a frame (0.15 ms at Depth 1, 0.3 to 0.4 ms at Depth 6 after 20 pulses on desktop); now it rebuilds about 1 frame in 30. The trade: each effect with live particles is its own draw call (sprites batched across effects), about 10 more draws at Depth 1 and 25 at Depth 6. Desktop `render*` still fell: 0.95 to 0.82 ms at Depth 1, 1.47 to 1.13 ms at Depth 6. `isRenderGroup` per effect was tried first (#93): the same extra draws and no saving. PIXI's particle `tint` setter takes a number as BGR, so tints go through `ColorUtils.rgbToBgr`. A `ParticleContainer` computes no bounds; nothing needs them (the world filter has a fixed `filterArea`, the masked entity filter uses `clipToLight()`).
- Light masks (#93): each light's stencil mask is a `PIXI.Mesh` triangle fan around the light (`lightFanIndices`, fixed per light; `Light.render()` rewrites only the positions with `writeLightFanPositions`). The polygon is star-shaped around its origin, so the fan covers it exactly, with no triangulation: a `Graphics` fill ran earcut on every moving light every frame (about 40% of the lightmap's CPU). The mesh is `no-batch`: a batched mesh or Graphics whose geometry changes makes PIXI rebuild its container's whole draw list. Both lightmap paths keep each drawn light's sprite and mask attached (pure `syncChildren`: `tempLightmapContainer` in Full Sight; in masked play that container and `playerViewGroup`, PERF-6 / #139), so a list is rebuilt only when its set changes (`?debug` `rebuilds N` on the segs/light line, a running count) (about 1 frame in 10 after LIDAR pulses at Depth 6), not every frame. Masks drawn both ways matched to within 6 edge pixels per light (Depths 1, 4, 6, 8).
- LIDAR scan (pure `lidar/LidarScan`, `scanLidar()`, once per pulse):
  - One `SpatialGrid.raycast` per ray (360 rays to 25 m, `getRayDirections` table, one reused hit object). A hit counts only when `t < maxRadius`: the original scan ignored a wall exactly at reach, and `raycast` alone would accept it.
  - Hits are stored per ray (`hitT`, `hitEdge`). Each neighbouring ray pair then walks the contour loop between its hits (at most 256 edges per walk; which walls are joined: the LIDAR section in rendering-and-input.md), so the result is a list of arc-length stretches per loop, not per-edge glows.
  - Exact ties: `raycast` keeps the lowest edge index, the original linear scan kept the first edge in grid-query cell order. They can only disagree for a ray passing exactly through a joint (both edges at a bit-identical `t`, same hit point). The ray parity test (`LidarScan.test.ts`, against the frozen original in `src/testing/lidarReference.ts`) covers 42 origins (spawn + every Sentry of Depths 1, 3, 6): 0 ties, `hitT` bit-identical, arc runs equal. `LidarScan.golden.test.ts` pins the stretches on 3 caves x 3 origins, rounded to 1 µm and hashed in sorted order: a few-ulp Math.hypot difference between Node versions reorders stretches with exactly equal triggers (symmetric walls around a tile-centre origin), which a raw or order-sensitive hash would flag.
  - Quality checks on the same 42 origins (`LidarScan.test.ts`): the stretches cover 99.5% to 100% of the wall a 16x denser scan hits (the old same-edge glows: 69% to 93%), and 0.06% of the drawn length is hidden from the origin (old: 1.2%). The hidden part is walls behind a corner narrower than the 1° ray spacing, which neither neighbouring ray sees.
  - Retained glow count is bounded by the cave: `LidarCoverage` only hands out wall that no earlier pulse revealed. Depth 6, 21 origins fired 3 times: 7,373 sub-segments after the first round and no more after that (7,185 before grazing stretches were split at `LidarConfig.maxRadialSpan`, +2.6%); the old scan added about 285 per pulse indefinitely (17,928 after 63 pulses).
  - `LidarPulse` keeps only timing and the arc: no per-frame arrays (`findOpenArcRuns()` writes into a per-pulse `Int32Array`; arc vertices come from the same cos/sin table).
- **Culling:**
  - `LightManager.update(view)` passes the visible world rect in meters (`viewBoundsFromPixels`, viewport / zoom, so it holds at 0.6x-2.0x).
  - `DynamicLight.update` skips the raycast when its current-radius circle (+1 m) misses the view (`light.culled`; the debug line shows the count).
  - Culled lights expose an empty polygon, never a stale one: `DynamicLight.update` sets the count to 0, so `getPolygon()`
    returns a count of 0. Code that reads polygons of non-player lights still skips culled ones (`light.culled`), as
    `LightRenderPipeline` does.
  - `Light.cullExempt` is set on the player light (the masked lightmap and `LightFalloffFilter` depend on it); don't clear it.
  - StaticLights compute once and are not culled.

## Benchmarks

`BENCH=1 npx vitest run src/testing/raycastBench.test.ts` runs the light-polygon, single-ray and LIDAR-scan benchmarks
(desktop Node). Past results and what they decided (grid, culling, the contour walk): `perf-history.md`.

## Dev leak check

- Run `npm run dev` and open `/?leakcheck`.
- `dev/LeakCheck` logs one `[leak] reset #N` line per level reset, sampled between detach and attach:
  - GSAP `tweens`: persistent HUD/audio/overlay tweens only; should be flat.
  - `orphans`: tweens targeting destroyed PIXI objects; must be 0 (logged as a warning).
  - PIXI `textures` / `gfxCtx` / `spriteCache`: private PIXI fields, `n/a` if renamed.
  - `lights` / `effects`: must be 0.
  - `pooled` bursts: grow to their caps by design.
- It warns when a metric rises across 5 resets in a row; `window.__echoesLeak()` prints a snapshot. Particles live in each effect's `ParticleContainer`, not in PIXI's sprite cache (#106), so pool warm-up doesn't move `spriteCache`.
- Built only behind `import.meta.env.DEV`, so it is absent from production bundles.

## Debug overlay (`?debug`)

One overlay for measuring and debugging: open `/?debug` on any build (production and preview included, unlike `?leakcheck`; `?debug&leakcheck` combines them), on desktop, a phone or a tablet. It replaced the old `?perf` panel and the `PIXI.Text` debug text with its backtick / `1`-`6` hotkeys: there are no debug keys, every control is a button.

- **Zero cost when off.** `createDebugFlags` (`core/DebugFlags`, pure) is the only `?debug` parser; without the param it returns no writer, `DebugOverlay.create` returns null and `DebugOverlay.current` stays null: no DOM, no stats buffers, no interval, no ticker callback, no GL wrapper, no `PIXI.Text`. `World.update` keeps one null check per timed stage. The module has no top-level `window` / `document` access (`Level` and `LevelFactory` import it).
- **Read-only flags.** Every reader takes `DebugFlags`. Without `?debug` it is the frozen `DebugConfig` defaults; with it, only `DebugOverlay` holds the `DebugToggles` writer. `Config.Debug` is never mutated. A new level re-reads the flags on build (`Level.applyDebugGeometryVisibility()`, `StageLayers.syncMapRevealVisibility()`), so toggles survive level swaps.
- **Panel.** Plain DOM (never `PIXI.Text`), bottom-left inside the safe areas, refreshed at 4 Hz. Only its buttons take pointer events (and never keyboard focus, so Space stays LIDAR), so the canvas stays playable. It sits above the HUD (z-index 950) but below the transition cover and the intro / pause menu, so a menu always owns input (the panel can never cover Play, Tutorial or Modes). Two columns that wrap on narrow screens: game state + timings | counters + buttons. Buttons come in three labelled rows; on/off buttons show their state filled (`aria-pressed`), cycling buttons show their value.
  - **PERF:** `Bloom`, `CRT`, `Bloom half/full`, `Lights`, `Layer: all` (A/B toggles, below).
  - **DEBUG:** `Wall Rim`, `Collisions` (edge-impact markers), `Wireframe` (smooth contour wireframe), `Map Reveal` (sets the map-reveal container's `renderable`, not `visible`: `MapRevealLayer` owns `visible` and its `clear()` runs on every level teardown, so the toggle survives level swaps), `Stalker senses|always` (the Stalkers' pursuit strategy, read live), `Masked` (the persisted `ModeSettings` masked play, the Full Sight switch's inverse, not a debug flag: `toggleMasked()` goes through the same `set()` as the Modes drawer, and the button follows the drawer through `ModeSettings.onChange`).
  - `Motes` (DEBUG row): the persistent motes (gameplay-systems.md, Micro-life). One extra draw call; compare `frame` p50 / p95 with it off and on. iPad 7th gen, depth 6 (35,960 motes), Full Sight, standing still: off and on both 59 fps, 17 / 20 / 22 ms (2026-12-30). Moving and collecting (all positions, about 290 KB, uploaded each frame): 59 fps, 17 / 21 / 38 ms, against 56 fps, 18 / 26 / 48 ms with motes off elsewhere in the cave.
  - **TEACH** (#256, docs/ui-and-flow.md, Onboarding): `Teach quiet|brief|guided` reloads with the next `OnboardingConfig` teaching style (`?debug&teach=`), `First run on|off` reloads as a brand-new player or not (`?debug&firstrun`). Under `?debug` the tips are never saved as seen, so every reload teaches again.
  - **PANEL:** `Freeze` holds the readout, `Copy` puts the whole readout on the clipboard in one block, `Cave link` copies a `?seed=&depth=` link that opens the live cave on any device (#145, `CaveLink`; "No cave link" in tutorial rooms), `Reset` clears the 120-frame windows, `Stats` (on by default) hides just the readouts so only the buttons remain (about 260 px tall: the compact phone layout), `Hide` collapses the panel to a single `Show` pill. Both pause the refresh. On a plain `http://` LAN preview Copy falls back to a selected textarea, since the async clipboard API needs a secure context. Safari rounds its high-resolution timer to whole milliseconds, so on an iPad only the big stages are trustworthy.
- **Game state** (`DebugReadout`, pure and unit-tested; sampled by `WorldDebugProbe`): full seed, the cave line (`FlowLabels.caveDebugLine`), player position (px and tile), velocity (m/s) and light (m, the player's health), camera offset, skin, masked on/off, the audio line (`AudioManager.getDebugLine()`), the Stalkers (strategy, each one's mode and hits left), average / max wall segments per light and ray x segment tests per frame, and the lightmap child-list rebuilds so far (`rebuilds N`: flat while the lights in view hold still).
- **Timings** (ms, rolling `p50` / `p95` / `max` over the last 120 frames, `RollingStats`):
  - `frame` is the gap between frame starts (about the rAF delta, not the capped ticker delta).
  - Stages of `World.update`: `input`, `physics` (with `steps`, the fixed 60 Hz steps run that frame, and `alpha`, the render interpolation fraction: at 60 Hz `steps` should read 1 nearly every frame; a 50 fps iPad mixes 1 and 2), `level`, `particles`, `lidar upd`, `camera`, `lights` (with `raycast` and `lightmap` sub-lines taken from the pipeline's own timers), `lidar rnd`. The masked entity filter has no CPU stage; its GPU pass shows in `render*`.
  - `render*` is CPU submit time of PIXI's render, measured by a ticker callback that runs after it. `unacct**` is frame minus all CPU stages: a proxy for GPU / vsync wait. True GPU time is not measurable on tablets, so use the A/B toggles and compare `frame` p50 / p95.
  - `draws` is GL draw calls per frame (a counter wrapped around the WebGL context only under `?debug`; `n/a` if the renderer is not WebGL).
- **Jank line.** Share of frames in the window over 17.5, 25 and 34 ms (`RollingStats.fractionAbove`). On a 60 Hz display a frame takes one refresh (16.7 ms) or two (33 ms), so a frame time near 20 ms flips between smooth and choppy; p50 and p95 hide that, the share over 25 ms shows it (aim for under about 5%).
- **Counters.** Lights drawn / culled / total, LIDAR glow segments and points, particles alive vs preallocated, active and pooled effects, entity count.
- **Level build.** Last build total and its buckets (`map+place`, `contours`, `physics`, `visuals`), plus the last full detach + attach (`reset`). Windows are cleared after each build, so percentiles describe the new cave. The swap frame of an exit transition (`DebugOverlay.skipFrame()`) records no `render*` or `draws` sample: its render time would also span the physics step and the whole rebuild, and sit in the new cave's `render*` max for 120 frames.
  - Placement (the `place` half of `map+place`) works on a pool parsed once from `openSpaces` (`LevelBlueprint`), not on the `"x,y"` strings. On a desktop Mac (Node, 40 seeds) Depth 6 placement went from 6.7 ms median / 12.4 ms max to 2.7 / 3.6 ms, with RNG draws and every tile choice unchanged (`Placement.golden.test.ts` pins the fallback paths).
- **Copy output.** A `commit <sha> <branch> (<preview | production | local>)` line naming the build the reading came from (`__BUILD_ID__`, set in `vite.config.ts` from Vercel's build variables, else local git; `DebugReadout.copyHeaderLines()`), a device header (`debug WxH dpr … | user agent`), the game state, the timing table, the counters, then a `toggles …` line with every A/B and debug switch, so a pasted reading records the setup it was taken with.
- **Reproducing a cave.** A cave depends on its seed and its depth, and the depth comes from the device's saved progress, so `?seed=` alone rebuilds a different cave on another device. The game state shows both: open `/?debug&seed=<seed>&depth=<N>` to build that first procedural cave anywhere. The depth override needs `?debug` (`createDebugFlags` parses it), is taken once by the first procedural cave (`GameFlow.takeDepthOverride()`) and is never saved; finishing that cave still counts as one completed level.
- **A/B toggles.**
  - `Bloom` / `CRT`: switch that half of the merged `BloomCrtFilter` off (bloom off skips its extract and blur passes); skin cycling cannot undo them. With both off the whole filter pass is skipped. Filter `resolution` stays 1.
  - `Lights`: skips the light update and lightmap render entirely and hides the lightmap layer.
  - `Bloom half` / `Bloom full`: the bloom blur at half resolution (shipped, `FiltersConfig.bloom.halfRes`) against full resolution, for same-session A/B on a device.
  - `Layer: all` / `Layer: -lightmap` / `-walls` / `-entities` / `-lidar`: hides one layer at a time (`entities` includes particles) to see where the GPU time goes; each tap moves to the next layer. `-lightmap` still renders the lightmap but hides its composite sprite.
- **Recording a baseline.** Use Depth 6 and compare a fresh cave with the numbers after 20 LIDAR pulses at zoom 0.6, 1 and 2. For each, note `frame` p50 / p95, `render*`, `lights`, `lidar rnd`, `draws`, then flip one toggle at a time. After a deploy, close and reopen the app on a tablet twice (the first launch only finds the update; docs/build-and-deploy.md) and check the build in the `?debug` Copy text's `commit` line.
- The always-on clock reads inside `LightRenderPipeline` (raycast, lightmap render) predate the overlay and are reused, not duplicated.

## Where the frame goes (current state)

Distilled from the readings in `perf-history.md` (2026-12-01 to 12-03). Re-measure before relying on a number.

- **Floor device: iPad 7th gen** (A10 Fusion, iPadOS WebKit, 1080x684 full screen at DPR 1). The goal there is smooth
  and consistent with full visual fidelity, not a locked 60 fps at any cost: no blurry compromises such as a 0.5x
  lightmap unless nothing else works. The phone (411x809) is a best case for CPU and a poor proxy for GPU load.
- **The iPad is fill-rate bound.** Halving the pixels (Split View) takes the frame from 25 to 17 ms with the same CPU
  stages. With the merged `BloomCrtFilter` (about 1 ms) and the half-resolution bloom blur (about 5 ms) it runs at
  about 20 ms p50 full screen, about 3 ms short of 60 fps. Hiding the entity layer (about 540 particles plus the
  entities) saved about 4 ms; hiding the lightmap, walls or LIDAR 1 ms or less.
- **The phone holds 60 fps** in a fresh cave and with about 8,800 retained LIDAR glows. `render*` grows with many
  glows (7.4 ms against about 2 ms fresh), not yet explained (see the open questions).
- **Decided; reopen only with new readings:** `PIXI.Mesh` lights (T12) no-go, because lights are 2 to 4 ms of CPU and
  the iPad is not CPU-bound. The 2026-12-09 audit argues a different cost, GPU fill and draw calls (its PERF-3); the owner
  decided to build it only if the Lights-toggle draw count at Depth 6 on the iPad shows that cost. Lightmap scale (T13) no-go: no gain and visibly softer (its `?debug` button was removed
  on 2026-12-05). Particle-count tuning (T13) no-go. Fewer bloom blur passes rejected on looks (the tester prefers four).
  Shipped: retained glow chunks, the merged Bloom + CRT filter, the half-resolution bloom blur, fan-mesh light masks
  kept attached between frames (desktop: the lightmap's render 1.0 to 0.36 ms at Depth 1 and 1.3 to 0.45 ms at Depth 6;
  only the masks became meshes, not T12's whole lights; #93), particles on `ParticleContainer` (#106, below), the world filter's
  fixed `filterArea` (skips a per-frame bounds walk: 0.07 / 0.25 ms on desktop at Depth 1 / 6; on the iPad `render*`
  read the same before and after, inside its 1 ms timer noise, 2026-12-07; rendering-and-input.md).
  Closed on the iPad (2026-12-05), not seen: a LIDAR fire spike (`scanLidar()` runs synchronously in the `input`
  stage) and Hardcore banding at a dim spawn (lights still start at baseAlpha ± alphaVariance by design).
- **Hardcore Mode cost about 2 to 3 ms of GPU on the iPad; since the one-pass lightmap it costs nothing measurable
  (#98, closed).** In portrait 810x954 at `seed=echo1` (2026-12-05), GPU
  wait (`unacct`) p50 / p95 read 11 / 13 ms with Hardcore off and 14 / 17 ms with Hardcore on, before the clip. The
  filter is now clipped to the player light's box (`MaskingSystem.clipToLight()`, see rendering-and-input.md), and
  read 13 / 15 to 13 / 16 ms on. That is at most about 1 ms saved, inside the iPad's 1 ms timer noise, and one of
  those clipped readings was a heavier cave (each preview origin keeps its own saved depth: pin it with `&depth=1`).
  The clip is kept: it is correct and skips a per-frame bounds walk. Next hypothesis: the rest is the
  Hardcore lightmap's extra render passes (stencil clip, eraser), plus the mid-frame switch to the filter's own
  render target, which a tile-based GPU pays whatever the area. The passes are now merged (#98): the Hardcore
  lightmap went from four render passes to one and normal play's from two to one, pixel-identical (desktop: Hardcore
  `render*` 1.05 to 1.13 ms -> 0.71 to 0.85 ms, framebuffer switches 14 -> 11 per frame). On the iPad (2026-12-08,
  build 84d16d7, `seed=echo1&depth=1`, standing at spawn, 13 lights) both modes now hold 59 fps: Hardcore off read
  frame 17 / 18 ms (p50 / p95), `unacct` 13 / 15, `render*` 1 / 1, 60 draws, jank >17.5 ms 17%; Hardcore on read
  frame 17 / 18, `unacct` 13 / 15, `render*` 1 / 1, 31 draws (2 lights drawn at zoom 1.8), jank 13%. Both are
  vsync-bound, so the GPU wait is the same and any remaining gap is under the iPad's 1 ms timer resolution; the
  Lights-off split was not needed. Caveat: the off reading was portrait 810x954 and the on reading landscape
  1080x684 (4% fewer pixels), small beside the 3 ms gap it replaces. If Hardcore ever costs again, the next suspect
  is `LightFalloffFilter`'s own render target: read Hardcore off / on with the `?debug` Lights toggle on, then off.

## Open questions (measure in `?debug` before acting)

From the 2026-12-05 audit and the [2026-12-09 unified audit](audits/2026-12-09-final-unified-audit.md) (its section 6;
IDs in brackets): each is a mechanism read from the code (and the PIXI 8.9 source) whose cost has not been measured yet.

- **Missing readings:** the iPad with the Sentry map reveal live, and the shipped half-resolution build with Bloom
  OFF / CRT OFF (the new floor). The audit's Phase 0 lists every reading and the item each one decides.
- **The entity layer's 4 ms on the iPad (PERF-1).** Hypothesis: about 29 particle containers at Depth 6, none culled
  off-screen, each its own draw; plus the 256x256 soft-circle frame drawn at 2 to 12 px from a non-power-of-two
  atlas without mipmaps. Read the draw count at Depth 6 and the frame time with the entity layer toggled.
  **Built in #149, reading pending:** `ParticleEffectManager.update(dt, view)` stops drawing an effect whose particles
  cannot reach the camera view (PIXI `renderable` on its container, never detached; pure `particleReach` / `circleInView`, 48 px
  margin) and skips stepping a static off-screen emitter; `?debug` shows `N culled` on its effects line (13 at Depth 6 in a
  headless check). The atlas is 256x512 with a 32 px `circle_soft_small` frame used by the effects drawn at 32 px or
  less (bursts, Sentry and switch glows); the 40 px torch / exit glows keep the 256 px frame. A frame's emissions are
  spread between the emitter's previous and current position (`emissionFraction`, RISK-7).
- **`render*` climbing to 7.4 ms with retained glows (PERF-2).** Hypothesis: `EdgeGlowSegment.render` strokes each
  0.16 m chord separately, about 8,800 batch entries after 15+ pulses, packed by time so no chunk can be culled.
  Read `render*` and the glow count after 15+ pulses at Depth 6. **Built in #152, reading pending:** retained glows
  are now one append-only `GlowMesh` (one draw call, uploads only on frames that add quads); the `?debug` Glow button
  (`Glow mesh` / `Glow strokes`, applied from the next cave) brings back the stroked chunks for the A/B. If the mesh
  wins on the iPad, delete the stroke path, `GlowChunkPacker` and the timed (`glowDuration > 0`) path (ARCH-2c).
- **The Bloom / CRT combine pass (PERF-4).** `highp` maths and a `sin` hash on every pixel, and vignette and
  curvature computed even at 0. The Bloom OFF / CRT OFF reading above decides it. **Built in #150, reading
  pending:** the grain samples a 128 px seeded noise texture (pure `CrtNoise`, shifted per frame by `noiseShift`)
  instead of the `sin` hash and no longer adds to alpha, the curvature branch is skipped at 0, and the bloom blur is the Kawase pass inlined in
  `BloomCrtFilter` (`pixi-filters` is gone). `highp` stays: the scanline `cos` argument runs to the screen height. The grain
  still covers every pixel at full strength: a version that faded it out over the darks (JUICE-6) left the player's
  light looking flat, and the owner kept the old look (2026-12-10).
- **Lightmap blend, walls, light polygons, allocations (PERF-5, PERF-7, PERF-8, ARCH-10; built in #151, reading
  pending).** The lightmap sprite draws with normal blend (it is the world's first draw onto a cleared target, so
  the image is unchanged). The wall fill is clipped into 256 px chunk meshes and `Level.cullWalls()` hides the ones
  off screen (`walls N drawn / M chunks` in `?debug`; 19 of 49 drawn at Depth 6 full screen in a headless check). A
  `DynamicLight` whose position and radius did not change keeps last frame's polygon and skips the mask upload
  (`kept N` on the segments line: torches, the player at rest). `getAllLights()` and `getPosition()` no longer
  allocate per call. Read the Depth 6 frame with `-walls` and the Lights toggle against the previous build.
- **Masked play as every player's path (PERF-6, RISK-2; fixed in #139, reading pending).** The masked lightmap
  rebuilt its player-view group's children every frame and added its mask before the group. Both child lists now stay
  attached (`syncChildren`) and the group comes first; PIXI 8.9 also hides the mask from the build as soon as
  `group.mask` is set. Confirm on the iPad: `rebuilds N` should stay flat while standing still, and step-capture the
  first frames of a cave.
