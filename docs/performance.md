# Performance notes

Rendering resolution, raycast internals, benchmarks, contour history and the dev leak check.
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
