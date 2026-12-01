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
- **Panel.** A plain DOM panel (bottom-left, never `PIXI.Text`) refreshed at 4 Hz. Only its buttons take pointer events, so the canvas stays playable. `Hide` collapses it, `Freeze` holds the readout, `Reset` clears the 120-frame windows, `Copy` puts the whole readout (device header, timings, counters) on the clipboard in one block; on a plain `http://` LAN preview it falls back to a selected textarea, since the async clipboard API needs a secure context. Safari rounds its high-resolution timer to whole milliseconds, so on an iPad only the big stages are trustworthy.
- **Timings** (ms, rolling `p50` / `p95` / `max` over the last 120 frames, `RollingStats`):
  - `frame` is the gap between frame starts (about the rAF delta, not the capped ticker delta).
  - Stages of `World.update`: `input`, `physics`, `level`, `particles`, `lidar upd`, `camera`, `lights` (with `raycast` and `lightmap` sub-lines taken from the pipeline's own timers), `masking`, `lidar rnd`.
  - `render*` is CPU submit time of PIXI's render, measured by a ticker callback that runs after it. `unacct**` is frame minus all CPU stages: a proxy for GPU / vsync wait. True GPU time is not measurable on tablets, so use the A/B toggles and compare `frame` p50 / p95.
  - `draws` is GL draw calls per frame (a counter wrapped around the WebGL context only under `?perf`; `n/a` if the renderer is not WebGL).
- **Counters.** Lights drawn / culled / total, LIDAR glow segments and points, particle sprites alive vs preallocated, active and pooled effects, entity count.
- **Level build.** Last build total and its buckets (`map+place`, `contours`, `physics`, `visuals`), plus the last full detach + attach (`reset`). Windows are cleared after each build, so percentiles describe the new cave.
- **A/B toggles.**
  - `Bloom` / `CRT`: enable flags only; skin cycling cannot undo them. Each one drops its filter out of the chain (`World.applyFilterPreset`), and with both off the whole filter pass is skipped. Filter `resolution` stays 1.
  - `Lights`: skips the light update and lightmap render entirely and hides the lightmap sprite.
  - `Lightmap 1.00x -> 0.75x -> 0.50x`: the lightmap `RenderTexture` is recreated at that fraction of the viewport (via `World.onResize`'s own path, so window resizes keep it) and `LightRenderPipeline.setLightmapScale()` draws the lights at zoom * scale; the sprite stays viewport-sized and is upscaled. At 1.00x nothing differs from normal play.
- **Recording a baseline.** Use Depth 6, debug text off, and compare a fresh cave with the numbers after 20 LIDAR pulses at zoom 0.6, 1 and 2. For each, note `frame` p50 / p95, `render*`, `lights`, `lidar rnd`, `draws`, then flip one toggle at a time. Hard-reload on a tablet after a deploy (the PWA may serve a cached build).
- The always-on clock reads inside `LightRenderPipeline` and `MaskingSystem` (raycast, lightmap render, mask time) predate the overlay and are reused, not duplicated.

## Depth 6 baselines (2026-12-01)

Production preview build, default skin (Bloom + CRT both on), Depth 6, debug text off, windows reset and settled about 5 s per reading. Times are `p50` ms unless marked; `frame` is `p50 / p95 / max`. The tablet has not been measured yet; the phone below is the weakest device so far.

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

**Status: implemented.** `LidarManager` now strokes each glow once into chunked retained Graphics (`GlowChunkPacker`, `LidarConfig.glowChunkSegments` = 800 sub-segments per chunk) instead of re-stroking every segment every frame; only the newest chunk is rebuilt while a pulse is still activating glows, and sealed chunks are static. Headless A/B (software GL, so only the CPU rows are meaningful), 20 pulses, 6,640 glows: `lidar rnd` p50 / p95 6.8 / 34.3 ms before, 0.0 / 0.1 ms after; `render*` 6.4 / 12.8 before, 1.3 / 2.2 after; draws 52 to 55 before, 60 after. The outline looks identical, and the timed-fade mode (`glowDuration` above 0) still expires glows. Not yet measured on the phone or iPad: re-run the 20-pulse reading there (target `frame` p95 under 18 ms on the phone).

### T12 / T13 go / no-go

| Ticket | Call | Why |
|---|---|---|
| T12 `PIXI.Mesh` lights | **No-go for now** | Would claw back part of about 5 ms in caves that already hold 60 fps with 8+ ms spare. Revisit only if the tablet or a weaker phone misses 60 fps in a fresh cave. |
| T13 lightmap scale | **No-go** | No measurable gain, visibly softer. The `?perf` toggle can stay as a diagnostic. |
| T13 particle tuning | **No-go** | `particles` is 0.8 to 1.2 ms (about 6% of the frame). |
| **New: LIDAR glow rendering** | **Go, top priority** | The only measured failure. Stop re-stroking thousands of constant-alpha segments per frame (for example append each glow once to retained geometry and only rebuild when one fades). Acceptance: 20 pulses at Depth 6 on this phone keeps `frame` p95 under 18 ms. |

### Known issues found while measuring

- **Filter `enabled` (fixed).** PIXI applies every filter in a chain regardless of `enabled` and only skips the pass when all are off, so until the fix the Bloom-only / CRT-only toggles did nothing and skins with `crt.enabled: false` still rendered CRT. `World.applyFilterPreset` now builds the chain from the enabled filters, and Ember and High-Bloom Solar explicitly enable the default CRT in `SkinsConfig` so their look is unchanged. The Bloom / CRT deltas in the tables above predate the fix and are not recorded; re-measure them on the phone.
- **Map-reveal artifacts on phones (fixed).** Lines fanned out from the world origin (top-left of a small room) during the Sentry map reveal on one Android phone, never on desktop or iPad. Root cause: stroking a PIXI arc path puts NaN vertices into the stroke geometry (measured 264 in practice room 3, about 14,400 at Depth 6). Desktop and iPad GPUs drop those triangles; that phone's GPU drew them. `traceContourLoops` now emits arcs as chords (8 per quarter), so the stroke geometry has zero non-finite values. Confirmed on the phone: gone.
- **Leak-check false positive during warm-up.** The drift warning fired once at reset 5 while the particle pools were still filling. It could ignore `spriteCache` while `pooled` is still rising.
- **Tablet baseline is missing.** Phone and desktop are recorded; add a tablet table when one is measured.
- **Target device is lower than the measured phone.** The baseline device for this game is a Samsung Galaxy A9+ class tablet (entry level), which has not been measured. Treat the phone numbers as a best case for CPU and a poor proxy for GPU (see the resolution caveat above): if the tablet is roughly 2 to 3 times slower (an estimate, not a measurement), the 8 ms of CPU a fresh cave uses on the phone becomes 16 to 24 ms and the T12 (`PIXI.Mesh` lights) no-go above should be re-opened. Re-measure on an A9+ as soon as one is available, and until then fix the LIDAR glow cost first, since it is the largest single cost.
