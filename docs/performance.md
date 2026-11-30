# Performance notes

Rendering resolution, raycast internals, benchmarks, contour history, the dev leak check and the `?perf` overlay.
Linked from `CLAUDE.md`; read before changing lights, LIDAR, contours or the render setup.

## Rendering resolution (deliberate DPR 1)

- `Game.init` calls `app.init({ width, height, backgroundColor })` with **no `resolution` and no `autoDensity`**.
- The canvas therefore renders at devicePixelRatio 1 on every device, by design.
- Do not "fix" this by adding `resolution: devicePixelRatio` or `autoDensity: true`.
  It is a deliberate choice: higher density scales the fill cost of the lightmap and the bloom/CRT filter chain, and changes the tuned look.
- Related rule: never lower `resolution` on a world filter (see `CLAUDE.md` Gotchas).
- The particle previewer (`particleEffectPreviewer/`) uses the same init.

## Raycast pipeline internals

- Lights and LIDAR take a `LightCollisionData` (`{ segments, grid }`) from `Level.getLightCollision()` / `LevelContext`, never a bare `Segment[]`.
- `utils/SpatialGrid` is a pure uniform grid:
  - 4 m cells, CSR layout, `Int32Array` stamp dedup, exact-AABB result.
  - No per-query allocation; built once per level.
- `gatherNearbySegments(data, bounds, scratchArray)` fills a per-light scratch array and returns the count.
  `grid: null` falls back to a linear filter (used for benchmarking).
- `LightUtils.buildLightPolygon(ox, oy, segs, count, numRays, radius, out: Float32Array)`:
  - Writes a radial vertex fan `[x0,y0,x1,y1,...]` (ascending fixed angles, cached cos/sin table) into the light's own buffer.
  - Read it with `light.getPolygon()` -> `{ buffer, count }`; never keep it across frames.
  - Its inner ray/segment test is an inlined copy of `CollisionUtils.raySegmentT` (calling it was ~1.7x slower; parity is tested).
- **Culling:**
  - `LightManager.update(view)` passes the visible world rect in meters (`viewBoundsFromPixels`, viewport / zoom, so it holds at 0.6x-2.0x).
  - `DynamicLight.update` skips the raycast when its current-radius circle (+1 m) misses the view (`light.culled`; the debug line shows the count).
  - Culled lights keep their stale polygon, so anything reading polygons of non-player lights must apply the same in-view check.
  - `Light.cullExempt` is set on the player light (MaskingSystem and player-view mode depend on it); don't clear it.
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
- Takeaways:
  - The 4.4x segment growth is what costs time.
  - The grid trims the nearby-segment search (~30%).
  - Culling is the biggest win.
- The earlier conclusion "a spatial index is not worth it" applied to blocky caves (~1.2k segments) and no longer holds.
- LIDAR on rounded edges:
  - ~4.6 ms per pulse construction (vs ~1.1 ms blocky), 43 glow groups vs 9.
  - A one-off cost on the fire frame; watch it on slow tablets.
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
- The rim Graphics is built lazily on first show, so levels that never press key `2` pay nothing.

## Dev leak check

- Run `npm run dev` and open `/?leakcheck`.
- `dev/LeakCheck` logs one `[leak] reset #N` line per level reset, sampled between detach and attach:
  - GSAP `tweens`: persistent HUD/audio/overlay tweens only; should be flat.
  - `orphans`: tweens targeting destroyed PIXI objects; must be 0 (logged as a warning).
  - PIXI `textures` / `gfxCtx` / `spriteCache`: private PIXI fields, `n/a` if renamed.
  - `lights` / `effects`: must be 0.
  - `pooled` bursts: grow to their caps by design.
- It warns when a metric rises across 5 resets in a row; `window.__echoesLeak()` prints a snapshot.
- Built only behind `import.meta.env.DEV`, so it is absent from production bundles.

## Perf overlay (`?perf`)

Measurement only: it changes nothing about how the game runs. Open `/?perf` on any build (production and preview included, unlike `?leakcheck`), on desktop or a tablet.

- **Zero cost when off.** Without the param `PerfOverlay.current` is null: no DOM, no stats buffers, no interval, no ticker callback, no GL wrapper. `World.update` keeps one null check per timed stage.
- **Panel.** A plain DOM panel (bottom-left, never `PIXI.Text`) refreshed at 4 Hz. Only its buttons take pointer events, so the canvas stays playable. `Hide` collapses it, `Freeze` holds the readout, `Reset` clears the 120-frame windows.
- **Timings** (ms, rolling `p50` / `p95` / `max` over the last 120 frames, `RollingStats`):
  - `frame` is the gap between frame starts (about the rAF delta, not the capped ticker delta).
  - Stages of `World.update`: `input`, `physics`, `level`, `particles`, `lidar upd`, `camera`, `lights` (with `raycast` and `lightmap` sub-lines taken from the pipeline's own timers), `masking`, `lidar rnd`.
  - `render*` is CPU submit time of PIXI's render, measured by a ticker callback that runs after it. `unacct**` is frame minus all CPU stages: a proxy for GPU / vsync wait. True GPU time is not measurable on tablets, so use the A/B toggles and compare `frame` p50 / p95.
  - `draws` is GL draw calls per frame (a counter wrapped around the WebGL context only under `?perf`; `n/a` if the renderer is not WebGL).
- **Counters.** Lights drawn / culled / total, LIDAR glow segments and points, particle sprites alive vs preallocated, active and pooled effects, entity count.
- **Level build.** Last build total and its buckets (`map+place`, `contours`, `physics`, `visuals`), plus the last full detach + attach (`reset`). Windows are cleared after each build, so percentiles describe the new cave.
- **A/B toggles.**
  - `Bloom` / `CRT`: enable flags only; skin cycling cannot undo them. Both off skips the whole filter pass. Filter `resolution` stays 1.
  - `Lights`: skips the light update and lightmap render entirely and hides the lightmap sprite.
  - `Lightmap 1.00x -> 0.75x -> 0.50x`: the lightmap `RenderTexture` is recreated at that fraction of the viewport (via `World.onResize`'s own path, so window resizes keep it) and `LightRenderPipeline.setLightmapScale()` draws the lights at zoom * scale; the sprite stays viewport-sized and is upscaled. At 1.00x nothing differs from normal play.
- **Recording a baseline.** Use Depth 6, debug text off, and compare a fresh cave with the numbers after 20 LIDAR pulses at zoom 0.6, 1 and 2. For each, note `frame` p50 / p95, `render*`, `lights`, `lidar rnd`, `draws`, then flip one toggle at a time. Hard-reload on a tablet after a deploy (the PWA may serve a cached build).
- The always-on clock reads inside `LightRenderPipeline` and `MaskingSystem` (raycast, lightmap render, mask time) predate the overlay and are reused, not duplicated.
