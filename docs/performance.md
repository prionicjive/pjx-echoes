# Performance notes

Rendering resolution, raycast internals, benchmarks, contour history, the dev leak check and the `?debug` overlay.
Linked from `CLAUDE.md`; read before changing lights, LIDAR, contours or the render setup.

## Rendering resolution (deliberate DPR 1)

- `Game.init` calls `app.init({ width, height, backgroundColor })` with **no `resolution` and no `autoDensity`**.
- The canvas therefore renders at devicePixelRatio 1 on every device, by design.
- Do not "fix" this by adding `resolution: devicePixelRatio` or `autoDensity: true`.
  It is a deliberate choice: higher density scales the fill cost of the lightmap and the bloom/CRT filter chain, and changes the tuned look.
- Related rule: never lower `resolution` on a world filter (why: the Bloom/CRT section of `rendering-and-input.md`). `configInvariants.test.ts` enforces both rules.
- The particle previewer (`particleEffectPreviewer/`) uses the same init.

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
  - Culled lights keep their stale polygon, so anything reading polygons of non-player lights must apply the same in-view check.
  - `Light.cullExempt` is set on the player light (Hardcore Mode's lightmap and `LightFalloffFilter` depend on it); don't clear it.
  - StaticLights compute once and are not culled.

## Raycast benchmark

- Setup: Depth 6, 21 dynamic lights (player + 20 Sentries), desktop Node, ms per frame of polygon building.
- Run it with `BENCH=1 npx vitest run src/testing/raycastBench.test.ts`.

| Variant | ms / frame |
|---|---|
| Old allocating path, blocky edges | 0.75 |
| Zero-alloc, blocky edges | 0.48 |
| Rounded edges, no grid (41 segs tested per light vs 9) | 1.99 |
| Rounded edges + grid | 1.38 |
| Rounded + grid + culling, 1.0x zoom | 0.33 |
| Rounded + grid + culling, 0.6x zoom | 0.61 |
| Rounded + grid + culling, 2.0x zoom | 0.32 |

- With culling, 6-9 of the 21 lights raycast per frame.
- Plain `Segment` objects (2026-12, interleaved A/B, five rounds, machine in a slower power state than the table above): every row 10-20% faster than the old Planck `Vec2` copies, e.g. rounded + grid 1.43 -> 1.18 ms, culled @1.0x 0.33 -> 0.27 ms.
- Single closest-hit rays, same file (`rays/ms` test), Depth 6, 21 origins x 360 rays:

| Ray length | gather + linear `raySegmentT` | `SpatialGrid.raycast` |
|---|---|---|
| 25 m (LIDAR) | ~28 rays/ms | ~2,000 rays/ms |
| 3 m (feeler) | ~2,050 rays/ms | ~4,500 rays/ms |
- Takeaways:
  - The 4.4x segment growth is what costs time.
  - The grid trims the nearby-segment search (~30%).
  - Culling is the biggest win.
- The earlier conclusion "a spatial index is not worth it" applied to blocky caves (~1.2k segments) and no longer holds.
- LIDAR pulse scan, same file (`ms per LIDAR pulse scan` test): Depth 6, 21 origins, best of 5 interleaved rounds, two runs (2026-12-01), plus the contour walk (2026-12-02, one run):

| Scan | ms / pulse |
|---|---|
| Original (gather ±25 m + linear `raySegmentT`, string-keyed grouping) | 5.1 / 11.3 |
| `scanLidar()` (`SpatialGrid.raycast`, edge-index grouping; #54) | 0.16 / 0.24 |
| `scanLidar()` (`SpatialGrid.raycast`, contour walk, ~340 stretches) | 0.13 |
| same, grazing stretches split at 0.5 m (~355 stretches; 2026-12-03, `unsplit` row of the same test for the A/B) | within ±4% of unsplit |

- That is 32x to 46x. The original's absolute time swings with the machine's power state (the earlier note said ~4.6 ms per pulse on rounded edges, ~1.1 ms blocky; the rays/ms rows above matched in both runs), so read the ratio.
- Tracing and stroking the stretches happens as the wavefront reaches them (a few per frame), not on the fire frame. None of this is measured on a tablet yet.
- Sentry map reveal strokes the full contour tessellation (~5.8k segments at Depth 6) once.
  Not benchmarked on a tablet; check there if a hitch shows.

## Cave contours history (Audits 1.5 + 1.6)

- The rounded contour pipeline replaced blocky merged tile edges for physics, lights, LIDAR and the Sentry map reveal.
- Segment count is about 5x the blocky list (Depth 6: 1,168 -> 5,850).
- The blocky merged-edge list survives only as test helpers (`createMergedEdgesFromTilemap()` in `src/testing/blockyEdges.ts`).
- Physics uses one closed Planck chain per loop (`PhysicsUtils.createChainsBodyFromLoops`), so there is no O(n^2) re-grouping of segments.
- Tuning (`Config.Contour`): `cornerRadius` 0.4 of a tile (max 0.5), `chordsPerQuarter` 4, so every vertex turns <= 22.5 degrees.

## Wall renderer history

- The old baked tile sprites and the blocky debug wireframe (`createTilemap`, `Debug.createVisibleWalls`, `showLevelGeometry`) are gone.
- `CaveWallRenderer` draws one static `Graphics` per level: no RenderTexture, no per-frame work.
- There is no antialias feather yet; add one only if stair-stepping shows.
- The rim Graphics is built lazily on first show, so levels that never turn on the `?debug` Wall Rim button pay nothing.

## Dev leak check

- Run `npm run dev` and open `/?leakcheck`.
- `dev/LeakCheck` logs one `[leak] reset #N` line per level reset, sampled between detach and attach:
  - GSAP `tweens`: persistent HUD/audio/overlay tweens only; should be flat.
  - `orphans`: tweens targeting destroyed PIXI objects; must be 0 (logged as a warning).
  - PIXI `textures` / `gfxCtx` / `spriteCache`: private PIXI fields, `n/a` if renamed.
  - `lights` / `effects`: must be 0.
  - `pooled` bursts: grow to their caps by design.
- It warns when a metric rises across 5 resets in a row; `window.__echoesLeak()` prints a snapshot. `spriteCache` is only judged once `pooled` has levelled off over the same window (each pooled burst keeps its particle sprites in PIXI's sprite cache), so pool warm-up no longer trips it.
- Built only behind `import.meta.env.DEV`, so it is absent from production bundles.

## Debug overlay (`?debug`)

One overlay for measuring and debugging: open `/?debug` on any build (production and preview included, unlike `?leakcheck`; `?debug&leakcheck` combines them), on desktop, a phone or a tablet. It replaced the old `?perf` panel and the `PIXI.Text` debug text with its backtick / `1`-`6` hotkeys: there are no debug keys, every control is a button.

- **Zero cost when off.** `createDebugFlags` (`core/DebugFlags`, pure) is the only `?debug` parser; without the param it returns no writer, `DebugOverlay.create` returns null and `DebugOverlay.current` stays null: no DOM, no stats buffers, no interval, no ticker callback, no GL wrapper, no `PIXI.Text`. `World.update` keeps one null check per timed stage. The module has no top-level `window` / `document` access (`Level` and `LevelFactory` import it).
- **Read-only flags.** Every reader takes `DebugFlags`. Without `?debug` it is the frozen `DebugConfig` defaults; with it, only `DebugOverlay` holds the `DebugToggles` writer. `Config.Debug` is never mutated. A new level re-reads the flags on build (`Level.applyDebugGeometryVisibility()`, `StageLayers.syncMapRevealVisibility()`), so toggles survive level swaps.
- **Panel.** Plain DOM (never `PIXI.Text`), bottom-left inside the safe areas, refreshed at 4 Hz. Only its buttons take pointer events (and never keyboard focus, so Space stays LIDAR), so the canvas stays playable. It sits above the HUD (z-index 950) but below the transition cover and the intro / pause menu, so a menu always owns input (the panel can never cover Play, Practice or Modes). Two columns that wrap on narrow screens: game state + timings | counters + buttons. Buttons come in three labelled rows; on/off buttons show their state filled (`aria-pressed`), cycling buttons show their value.
  - **PERF:** `Bloom`, `CRT`, `Bloom half/full`, `Lights`, `Lightmap 1.00x`, `Layer: all` (A/B toggles, below).
  - **DEBUG:** `Wall Rim`, `Collisions` (edge-impact markers), `Wireframe` (smooth contour wireframe), `Map Reveal` (sets the map-reveal container's `renderable`, not `visible`: `MapRevealLayer` owns `visible` and its `clear()` runs on every level teardown, so the toggle survives level swaps), `Hardcore` (the persisted `ModeSettings` Hardcore Mode, not a debug flag: same `toggleHardcore()` path as the Modes drawer, and the button follows the drawer through `ModeSettings.onChange`).
  - **PANEL:** `Freeze` holds the readout, `Copy` puts the whole readout on the clipboard in one block, `Reset` clears the 120-frame windows, `Stats` (on by default) hides just the readouts so only the buttons remain (about 260 px tall: the compact phone layout), `Hide` collapses the panel to a single `Show` pill. Both pause the refresh. On a plain `http://` LAN preview Copy falls back to a selected textarea, since the async clipboard API needs a secure context. Safari rounds its high-resolution timer to whole milliseconds, so on an iPad only the big stages are trustworthy.
- **Game state** (`DebugReadout`, pure and unit-tested; sampled by `WorldDebugProbe`): full seed, the cave line (`FlowLabels.caveDebugLine`), player position (px and tile) and velocity (m/s), camera offset, skin, Hardcore on/off, the audio line (`AudioManager.getDebugLine()`), average / max wall segments per light and ray x segment tests per frame.
- **Timings** (ms, rolling `p50` / `p95` / `max` over the last 120 frames, `RollingStats`):
  - `frame` is the gap between frame starts (about the rAF delta, not the capped ticker delta).
  - Stages of `World.update`: `input`, `physics`, `level`, `particles`, `lidar upd`, `camera`, `lights` (with `raycast` and `lightmap` sub-lines taken from the pipeline's own timers), `lidar rnd`. Hardcore Mode's entity filter has no CPU stage; its GPU pass shows in `render*`.
  - `render*` is CPU submit time of PIXI's render, measured by a ticker callback that runs after it. `unacct**` is frame minus all CPU stages: a proxy for GPU / vsync wait. True GPU time is not measurable on tablets, so use the A/B toggles and compare `frame` p50 / p95.
  - `draws` is GL draw calls per frame (a counter wrapped around the WebGL context only under `?debug`; `n/a` if the renderer is not WebGL).
- **Jank line.** Share of frames in the window over 17.5, 25 and 34 ms (`RollingStats.fractionAbove`). On a 60 Hz display a frame takes one refresh (16.7 ms) or two (33 ms), so a frame time near 20 ms flips between smooth and choppy; p50 and p95 hide that, the share over 25 ms shows it (aim for under about 5%).
- **Counters.** Lights drawn / culled / total, LIDAR glow segments and points, particle sprites alive vs preallocated, active and pooled effects, entity count.
- **Level build.** Last build total and its buckets (`map+place`, `contours`, `physics`, `visuals`), plus the last full detach + attach (`reset`). Windows are cleared after each build, so percentiles describe the new cave.
  - Placement (the `place` half of `map+place`) works on a pool parsed once from `openSpaces` (`LevelBlueprint`), not on the `"x,y"` strings. On a desktop Mac (Node, 40 seeds) Depth 6 placement went from 6.7 ms median / 12.4 ms max to 2.7 / 3.6 ms, with RNG draws and every tile choice unchanged (`Placement.golden.test.ts` pins the fallback paths).
- **Copy output.** A device header (`debug WxH dpr … | user agent`), the game state, the timing table, the counters, then a `toggles …` line with every A/B and debug switch, so a pasted reading records the setup it was taken with.
- **A/B toggles.**
  - `Bloom` / `CRT`: switch that half of the merged `BloomCrtFilter` off (bloom off skips its extract and blur passes); skin cycling cannot undo them. With both off the whole filter pass is skipped. Filter `resolution` stays 1.
  - `Lights`: skips the light update and lightmap render entirely and hides the lightmap layer.
  - `Bloom half` / `Bloom full`: the bloom blur at half resolution (shipped, `FiltersConfig.bloom.halfRes`) against full resolution, for same-session A/B on a device.
  - `Layer: all` / `Layer: -lightmap` / `-walls` / `-entities` / `-lidar`: hides one layer at a time (`entities` includes particles) to see where the GPU time goes; each tap moves to the next layer. `-lightmap` still renders the lightmap but hides its composite sprite.
  - `Lightmap 1.00x -> 0.75x -> 0.50x`: the lightmap `RenderTexture` is recreated at that fraction of the viewport (via the same `StageLayers.recreateLightmap()` path as a window resize, so resizes keep it; the toggle itself applies immediately) and `LightRenderPipeline.setLightmapScale()` draws the lights at zoom * scale; the sprite stays viewport-sized and is upscaled. At 1.00x nothing differs from normal play.
- **Recording a baseline.** Use Depth 6 and compare a fresh cave with the numbers after 20 LIDAR pulses at zoom 0.6, 1 and 2. For each, note `frame` p50 / p95, `render*`, `lights`, `lidar rnd`, `draws`, then flip one toggle at a time. Hard-reload on a tablet after a deploy (the PWA may serve a cached build).
- The always-on clock reads inside `LightRenderPipeline` (raycast, lightmap render) predate the overlay and are reused, not duplicated.

## Depth 6 baselines (2026-12-01)

Production preview build, default skin (Bloom + CRT both on), Depth 6, debug text off, windows reset and settled about 5 s per reading. Times are `p50` ms unless marked; `frame` is `p50 / p95 / max`. This first baseline is phone and desktop only; the iPad 7th gen floor device was measured afterwards (sections below).

**Phone** (411x809, 60 Hz, vsync-locked: `frame` can never go below 16.6, so read `unacct**` as spare time).

| # | Setup | frame | lights (raycast / lightmap) | lidar rnd | render* | unacct** | draws | lights drawn / culled / total |
|---|---|---|---|---|---|---|---|---|
| 1 | Fresh, zoom 0.62 | 16.6 / 17.9 / 18.9 | 5.0 (2.5 / 2.6) | 0.0 | 2.0 | 8.1 | 84 | 23 / 8 / 36 |
| 2 | Fresh, zoom 1.0 | 16.7 / 17.2 / 18.0 | 4.2 (2.1 / 1.9) | 0.0 | 2.4 | 8.3 | 36 | 8 / 17 / 36 |
| 3 | Fresh, zoom 2.0 | 16.6 / 17.8 / 18.3 | 2.8 (1.1 / 1.7) | 0.0 | 2.0 | 9.8 | 27 | 6 / 15 / 35 |
| 4 | Lights OFF, zoom 1.0 | 16.6 / 18.1 / 19.0 | 0.1 | 0.0 | 1.4 | 13.6 | 10 | 0 / 17 / 34 |
| 5 | Lightmap 0.75x, zoom 1.0 | 16.6 / 17.4 / 18.8 | 1.9 (0.9 / 1.0) | 0.0 | 1.5 | 11.7 | 30 | 6 / 14 / 33 |
| 6 | Lightmap 0.50x, zoom 1.0 | 16.6 / 17.2 / 18.0 | 3.3 (1.5 / 1.9) | 0.0 | 2.4 | 9.0 | 33 | 7 / 13 / 32 |
| 7 | **After 20 LIDAR pulses**, zoom 1.0 | **32.2 / 46.4 / 53.0** | 0.9 (0.4 / 0.5) | **11.4** (p95 18.9, max 28.9) | **17.7** (p95 23.6) | 0.6 | 28 | 5 / 14 / 31 |

Reading 7 had 10139 glow segments / 20278 points alive. Other rows: `particles` 0.8 to 1.2, `physics` 0.4 to 0.5, everything else 0.1 or less. Level build on the phone: 92 to 122 ms (reset 103 ms), hidden behind the transition. Values in readings 6 and 7 were read off screenshots by OCR; the conclusions do not depend on the last digit.

**Desktop** (238 fps: the display / compositor caps it even with `--disable-frame-rate-limit --disable-gpu-vsync`, so `frame` stays 4.2 and only CPU stages are comparable).

| Setup | viewport | lights (raycast / lightmap) | render* | draws | lights drawn / culled / total |
|---|---|---|---|---|---|
| Fresh, zoom 0.6 | 2227x1302 | 1.7 (0.8 / 0.8) | 0.3 | 117 | 34 / 0 / 36 |
| Lights OFF, zoom 1.0 | 1524x1302 | 0.0 | 0.4 | 10 | 0 / 4 / 36 |
| Lightmap 0.50x, zoom 1.0 | 1524x1302 | 1.7 (0.8 / 0.9) | 0.4 | 117 | 35 / 0 / 36 |
| Earlier seed: zoom 0.6 / 0.94 / 2.0 | 1524x1302 | 1.2 / 1.0 / 0.5 | 0.2 to 0.3 | 101 / 98 / 41 | 30 / 30 / 11 drawn |

Total CPU per frame on desktop is about 2 ms of a 4.2 ms frame. LIDAR after 20 pulses was not measured on desktop.

**Leak check** (dev build, 10 resets): `textures` 16, `gfxCtx` 3, `tweens` 0 and `orphans` 0 stayed flat. `spriteCache` climbed 1, 19, 40, 40 and then jumped to about 173 at reset 5, where it stayed (163 to 177) through reset 10 while `pooled` levelled off at 24 to 26. That is the particle pools warming to their caps (by design), not a leak, but it tripped the "rising across 5 resets" warning once at reset 5. Cycling the Lightmap button left `textures` flat (the old `RenderTexture` is destroyed on each change).

**Bloom / CRT deltas** (phone, after the filter-chain fix, Depth 6, zoom 1.0, same cave, `frame` is `p50 / p95 / max`):

| Setup | frame | lights | render* | unacct** | draws | lights drawn / culled / total |
|---|---|---|---|---|---|---|
| Bloom + CRT ON | 16.7 / 17.5 / 19.2 | 3.7 | 1.7 | 9.6 | 45 | 11 / 16 / 36 |
| Bloom OFF only | 16.6 / 17.4 / 19.5 | 2.0 | 1.1 | 12.2 | 33 | 10 / 16 / 35 |
| CRT OFF only | 16.6 / 17.3 / 18.1 | 3.0 | 1.5 | 10.9 | 41 | 10 / 13 / 34 |
| Both OFF | 16.6 / 17.7 / 18.4 | 4.6 | 1.6 | 9.0 | 34 | 10 / 15 / 34 |

`frame` is identical in all four (vsync-locked), so the phone's GPU finishes both filters inside 16.6 ms and their GPU cost cannot be seen at all. What does show: Bloom is about 12 draw calls and about 0.6 ms of CPU submit, CRT about 4 draw calls and about 0.2 ms. `lights` and `unacct**` differ because the player was not standing in the same place (raycast ranged 1.1 to 2.8 ms with 10 or 11 lights drawn), so do not attribute them to the filters; `both OFF` drawing more than `Bloom OFF` is the same noise (draw counts are good to about plus or minus 5 here).

**Resolution caveat.** The canvas is DPR 1, so this phone renders only 411x809 (0.33 Mpx). Bloom, CRT and the lightmap are fill-rate work that scales with pixel count, and a Galaxy A9+ will render a several times larger canvas (roughly 2 to 4 times the pixels; an estimate, the real CSS viewport has not been checked) on a much slower GPU. A clean result here says nothing about the tablet's GPU load, which is the main reason the tablet must be measured before deciding on filter or lightmap changes.

### Findings

1. **A fresh cave is not a bottleneck.** The phone holds a locked 60 fps at every zoom: `p95` 17.2 to 18.1 ms, `max` under 19 ms, with 8 to 10 ms of each frame spare (`unacct**`).
2. **Lights are the largest CPU stage** (2.8 to 5.0 ms depending on zoom and lights in view; about 5 ms including their share of `render*`; Lights OFF takes `draws` from 36 to 10). They are still not what limits the frame.
3. **Lightmap scale does nothing measurable and looks worse.** `frame` is unchanged at 0.75x and 0.50x; the `lights` numbers move with how many lights are in view (6, 7 and 8 drawn), not with the scale (0.75x came out cheapest, 0.50x dearer). The render-target size only changes GPU fill, which is hidden under vsync. It is visibly softer on the phone, so the opaque walls (hypothesis H3) do not hide the difference there. Desktop and CPU timings show no change either.
4. **LIDAR glow is the real problem.** After 20 pulses the phone drops to about 31 fps and is CPU-bound (`unacct**` 0.6): `lidar rnd` 11.4 ms plus `render*` 17.7 ms (up from 2.4). `LidarConfig.glowDuration` is 0 (glows never expire), so every pulse adds about 500 segments forever, and `LidarManager.render` clears one Graphics and re-strokes every segment every frame (one Graphics stroke per sub-segment). Cost grows linearly with pulses fired: roughly 2.6 ms of extra CPU per 1000 segments on this phone, so a 60 fps budget runs out at roughly 3000 segments, about 6 pulses (extrapolated from one data point, not measured).

**Status: implemented.** `LidarManager` now strokes each glow once into chunked retained Graphics (`GlowChunkPacker`, `LidarConfig.glowChunkSegments` = 800 sub-segments per chunk) instead of re-stroking every segment every frame; only the newest chunk is rebuilt while a pulse is still activating glows, and sealed chunks are static. Headless A/B (software GL, so only the CPU rows are meaningful), 20 pulses, 6,640 glows: `lidar rnd` p50 / p95 6.8 / 34.3 ms before, 0.0 / 0.1 ms after; `render*` 6.4 / 12.8 before, 1.3 / 2.2 after; draws 52 to 55 before, 60 after. The outline looks identical, and the timed-fade mode (`glowDuration` above 0) still expires glows. On-device results are in the next section.

### On-device results after the retained-glow fix, and the iPad 7th gen floor device

Readings taken with the Copy button of the then `?perf` overlay (now `?debug`) on the merged build. The canvas is DPR 1 on both devices (the phone reports dpr 2.625 and the iPad dpr 2, but the game renders 411x809 and 810x954 pixels). Safari-family timers are whole milliseconds, so only the big stages mean anything on the iPad. The iPad runs Chrome for iOS (WebKit).

| Device / setup | frame p50 / p95 / max | lights (raycast / lightmap) | lidar rnd | render* | unacct** | draws | glow segs |
|---|---|---|---|---|---|---|---|
| Phone, Depth 1, many pulses, zoom varied | 16.6 / 19.1 / 20.5 | 2.3 (1.0 / 1.3) | 0.0 | 7.4 (p95 10.9) | 5.9 | 53 | 8,798 |
| iPad, Depth 1, many pulses, zoom 0.68 | 23 / 27 / 35 | 2 (1 / 1) | 0 | 5 (p95 8) | 14 | 39 | 8,203 |
| iPad, fresh Depth 6, zoom 1.0 | 23 / 25 / 33 | 3 (2 / 2) | 0 | 2 (p95 4) | 14 | 48 | 0 |

Before the fix, for comparison: phone, Depth 6, 20 pulses (10,139 segments) was 32.2 / 46.4 / 53.0 with `lidar rnd` 11.4 and `render*` 17.7; iPad, practice room 3, 20 pulses and a reveal (8,525 segments) was 44 / 64 / 70 with `lidar rnd` 10 and `render*` 17. The scenes are not identical (depth, zoom), but the glow cost is gone: `lidar rnd` is about 0 on both devices with about 8,000 to 8,800 glow segments.

What the numbers say:

1. **The LIDAR fix worked.** The phone holds 60 fps with 8,800 glows (it was 31 fps with 10,100). The acceptance target of `frame` p95 under 18 ms was narrowly missed (19.1, with variable zoom and a Depth 1 cave, so not strictly the same test). The iPad roughly halved its frame time (44 to 23 ms p50).
2. **`render*` is still elevated with many glows.** Phone 7.4 ms with 8,800 glows against about 2 ms for a fresh cave on an earlier reading. There is no like-for-like fresh Depth 1 reading yet, so how much of that is the retained chunks (about 11 separate non-batched draws, each stroke instruction a batch inside its chunk) is not established. Candidate follow-ups if it matters: fewer, larger chunks (a bigger `glowChunkSegments`), or baking sealed chunks into one texture.
3. **The iPad is GPU-bound, not CPU-bound.** In a fresh Depth 6 cave the CPU stages add up to about 7 ms but the frame is 23 ms, leaving `unacct**` at 14 ms. The frame time is the same 23 ms at Depth 1 / zoom 0.68 with 8,000 glows and at Depth 6 / zoom 1.0 with none, so it does not depend on the scene: that points at fixed full-screen work (Bloom, CRT, the lightmap and its composite at 810x954). That cannot be confirmed from these readings; it needs the Bloom OFF / CRT OFF / both OFF / Lights OFF readings on the iPad.
4. **Lights are cheap on the iPad** (2 to 3 ms of CPU for 13 lights drawn), so T12 stays a no-go: it would only cut CPU, and the iPad's problem is not CPU.
5. **Level builds are slower on the iPad** (132 ms at Depth 1, 227 ms at Depth 6; 47 to 129 ms on the phone). They are hidden behind the transition card, so this is a note, not a problem.
6. **Missing:** a usable iPad reading with the Sentry map reveal active (the one taken was frozen right after the level build, so every timing was zero). Filter and lights toggles on the iPad are recorded in the next section.

### iPad toggle readings and the merged Bloom + CRT filter

iPad 7th gen, Chrome for iOS, Depth 6, fresh cave, zoom 1.0 (whole-millisecond timers, 60 Hz display, so 17 ms is the vsync floor). Each row is a separate reading with the player standing in a slightly different place, so the number of lights drawn differs (10 to 19) and moves the frame by 1 to 2 ms; treat differences under about 2 ms as noise.

| Setup | frame p50 / p95 / max | unacct** | draws | lights drawn |
|---|---|---|---|---|
| Bloom + CRT + Lights ON (two-filter chain) | 24 / 26 / 29 | 14 | 66 | 19 |
| Bloom OFF only | 18 / 22 / 26 | 9 | 60 | 18 |
| CRT OFF only | 20 / 23 / 31 | 12 | 59 | 16 |
| Bloom OFF + CRT OFF | 17 / 18 / 22 | 9 | 52 | 16 |
| Lights OFF (filters ON) | 18 / 20 / 22 | 12 | 10 | 0 |
| Bloom OFF, lightmap 0.50x | 21 / 25 / 31 | 13 | 60 | 16 |

**Merged filter, same-session A/B** (both ON, Lights ON, same cave and spot):

| | frame p50 / p95 / max | unacct** | draws |
|---|---|---|---|
| Two-filter chain (old) | 21 / 25 / 32 (48 fps) | 14 / 16 / 19 | 42 |
| `BloomCrtFilter` (new, shipped) | 20 / 24 / 37 (50 fps) | 14 / 16 / 28 | 41 |

What this says:
1. **The merge is worth about 1 ms (about 5%)**, at the edge of what the timers resolve. It removes the CRT's own full-resolution pass and is pixel-identical to the old chain (max 1/255 difference, all five skins), so it stays. The earlier idea that the two-filter chain had about 3 ms of extra structural overhead was wrong: that gap came from comparing readings at different scene positions (19 lights drawn against 10 to 16).
2. **Bloom is the remaining filter cost** (about 3 ms on the iPad: Bloom OFF only 18 ms against both-off 17 ms in the same cave position; its extract, four blur passes and combine are full-resolution passes at 810x954), CRT about 1 ms, now folded into the combine pass.
3. **Lights are about 4 ms of CPU plus a couple of ms of GPU**; Lights OFF removes about 56 draw calls but only about 2 ms of non-CPU time.
4. **Lightmap 0.50x is no faster** (21 ms against 18 ms for the same setup at 1.00x). It stays rejected.
5. **The iPad is now at about 50 fps with p95 24 ms in a fresh cave** and with 8,000 retained glows (23 ms before the merge). Reaching a locked 60 would need roughly 3 ms more, and the only remaining lever that costs nothing visible is the bloom's blur resolution (computing the glow at reduced resolution in its own layer, never as a world filter: lowering a world filter's resolution softens the entire world). That needed a side-by-side visual check first; it was built as a half-resolution blur inside `BloomCrtFilter` and measured in the next section.

### iPad layer and blur probes, Split View, and the half-resolution bloom

iPad 7th gen, Chrome for iOS, Depth 6, fresh cave, zoom 1.0, whole-millisecond timers. Overlay Copy readings (then `?perf`, now `?debug`), window 120 frames. `>17.5` / `>25` are the jank line (share of frames over that many ms). The 1080x684 canvas is the iPad full screen; Split View is 535x659 (about half the pixels).

**Layer and blur probes** (1080x684; "Blur N" is the number of full-resolution Kawase passes in the bloom, shipped before the half-resolution change used 4):

| # | Setup | frame p50 / p95 / max | fps | unacct** | draws | >17.5 / >25 / >34 | lights drawn |
|---|---|---|---|---|---|---|---|
| 1 | Baseline: Layer all, Blur 4 | 25 / 29 / 33 | 40 | 15 | 59 | 100% / 43% / 0% | 16 |
| 2 | Layer: -lightmap | 24 / 28 / 31 | 42 | 14 | 61 | 100% / 27% / 0% | 17 |
| 3 | Layer: -walls | 24 / 29 / 33 | 42 | 15 | 55 | 100% / 19% / 0% | 15 |
| 4 | Layer: -entities (includes particles) | 21 / 24 / 28 | 48 | 15 | 43 | 100% / 3% / 0% | 11 |
| 5 | Layer: -lidar | 24 / 29 / 56 | 42 | 14 | 56 | 100% / 23% / 2% | 17 |
| 6 | Blur 3 | 23 / 27 / 33 | 43 | 14 | 55 | 100% / 11% / 0% | 15 |
| 7 | Blur 2 | 21 / 24 / 27 | 48 | 13 | 51 | 99% / 3% / 0% | 13 |
| 8 | Blur 1 | 20 / 24 / 37 | 50 | 12 | 50 | 97% / 3% / 1% | 13 |
| 9 | Split View 535x659, everything on | 17 / 20 / 22 | 59 | 9 | 41 | 23% / 0% / 0% | 10 |

CPU stages were the same in every row (`lights` 3 to 4, `render*` 2 to 3, `particles` 2, everything else 0 to 1), with 542 particles alive and `lidar` 0 glows. Level build 262 ms (map+place 110, contours 13, physics 54, visuals 85).

**Bloom half vs full, same-session A/B** (`Bloom half` / `Bloom full` toggle):

| Canvas | Bloom | frame p50 / p95 / max | fps | unacct** | draws | >17.5 / >25 / >34 | lights drawn |
|---|---|---|---|---|---|---|---|
| 535x659 (Split View) | full | 17 / 22 / 32 | 59 | 9 / 14 / 24 | 35 | 44% / 3% / 0% | 8 |
| 535x659 (Split View) | half (first version, 3 passes, odd-size drift) | 17 / 18 / 20 | 59 | 8 / 9 / 12 | 28 | 11% / 0% / 0% | 6 |
| 1080x684 (full screen) | full | 25 / 27 / 40 | 40 | 15 / 17 / 28 | 56 | 100% / 30% / 1% | 15 |
| 1080x684 (full screen) | half (shipped, 4 passes, even frame) | 20 / 24 / 38 | 50 | 11 / 13 / 26 | 53 | 100% / 3% / 1% | 14 |

What this says:
1. **The iPad is fill-rate bound.** Halving the pixels (Split View) takes the frame from 25 to 17 ms and the share of frames over 25 ms from 43% to 0%, with the same CPU stages. The frame time follows the pixel count, not the scene.
2. **The bloom blur is the biggest per-pixel cost we control.** Fewer full-resolution passes buy about 2 ms per pass (Blur 4 to 2: 25 to 21 ms, over-25-ms frames 43% to 3%), but the tester prefers the spread of Blur 4 (Blur 3 to a lesser extent) and finds Blur 2 only acceptable, so narrowing the blur was rejected.
3. **Half-resolution bloom keeps the Blur 4 look and recovers about 5 ms** at full screen (25 to 20 ms p50, over-25-ms frames 30% to 3%). The reading at 535x659 was taken on the first version, which the tester called "blockier"; that was an odd-canvas sampling drift plus three coarser passes, fixed before the 1080x684 pair. On the shipped version the tester sees essentially no visual difference between `Bloom half` and `Bloom full`.
4. **The other layers are small.** Hiding the lightmap, walls or LIDAR moves the frame by 1 ms or less (within the 2 ms noise of whole-ms timers and a moving player). Hiding entities saves about 4 ms, but that layer includes about 540 particle sprites, 123 entities and the player, and the lights drawn also fell from 16 to 11, so it is not an isolated particle cost.
5. **Still at 20 ms, not 17.** 60 fps on the iPad's full screen needs about 3 more ms; the remaining candidates are the `entities` layer cost (particles) and the filter's other full-resolution passes. Not yet measured: a reading with the Sentry map reveal live, and the shipped half-resolution build with Bloom OFF / CRT OFF for a new floor.

### T12 / T13 go / no-go

| Ticket | Call | Why |
|---|---|---|
| T12 `PIXI.Mesh` lights | **No-go** | The iPad misses 60 fps in a fresh cave (23 ms) but its CPU is about 7 ms of that; lights are 2 to 3 ms. Mesh lights only cut CPU, so they would not fix the iPad. |
| T13 lightmap scale | **No-go** | No measurable gain, visibly softer. The `?debug` Lightmap toggle stays as a diagnostic. |
| T13 particle tuning | **No-go** | `particles` is 0.8 to 1.2 ms (about 6% of the frame). |
| LIDAR glow rendering | **Done** (retained chunks) | Phone back to 60 fps with about 8,800 glows; iPad about halved. Remaining question is the `render*` cost with many glows (finding 2 above). |
| iPad GPU-bound work (Bloom, CRT, lightmap, composite) | **Done** (merge + half-res bloom, PR #50) | Bloom + CRT merged into one pass (about 1 ms); the bloom blur now runs at half resolution inside `BloomCrtFilter` (`FiltersConfig.bloom.halfRes`): 25 to 20 ms p50 at full screen, over-25-ms frames 30% to 3%, no visible difference. About 3 ms short of a locked 60. |

### Known issues found while measuring

- **Filter `enabled` (fixed).** PIXI applies every filter in a chain regardless of `enabled` and only skips the pass when all are off, so until the fix the Bloom-only / CRT-only toggles did nothing and skins with `crt.enabled: false` still rendered CRT. `PostFx.applySkin` (originally in World) now builds the chain from the enabled filters, and Ember and High-Bloom Solar explicitly enable the default CRT in `SkinsConfig` so their look is unchanged. The phone's Bloom / CRT deltas were re-measured after the fix (table above).
- **Map-reveal artifacts on phones (fixed).** Lines fanned out from the world origin (top-left of a small room) during the Sentry map reveal on one Android phone, never on desktop or iPad. Root cause: stroking a PIXI arc path puts NaN vertices into the stroke geometry (measured 264 in practice room 3, about 14,400 at Depth 6). Desktop and iPad GPUs drop those triangles; that phone's GPU drew them. `traceContourLoops` now emits arcs as chords (8 per quarter), so the stroke geometry has zero non-finite values. Confirmed on the phone: gone.
- **Leak-check false positive during warm-up (fixed).** The drift warning fired at reset 5 (and 6) while the particle pools were still filling. `findDriftingMetrics` now takes a `drivenBy` map, and `LeakCheck` skips `spriteCache` while `pooled` rose over the same window.
- **iPad baseline is partial.** Fresh Depth 6, Depth 1 with glows, the Bloom / CRT / Lights toggles, the layer and blur probes and the half-resolution bloom A/B are recorded (above). Still missing: a reveal reading with live timings.
- **Floor device is an iPad 7th generation** (A10 Fusion, iPadOS WebKit, 810x954 canvas at DPR 1, about 0.77 Mpx, 2.3 times the phone's pixel count). The goal there is smooth and consistent rather than a locked 60 fps, with as much visual fidelity as possible: no blurry compromises such as a 0.5x lightmap unless nothing else works. The earlier Galaxy A9+ assumption is superseded; the phone is a best case for CPU and a poor proxy for GPU load (see the resolution caveat above).
