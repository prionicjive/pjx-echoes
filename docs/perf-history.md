# Performance history

Dated measurements, benchmarks and the decisions they led to, moved out of `performance.md` so that sessions changing
lights, LIDAR or the render setup don't have to read them. **Not required reading.** The rules, the tools (`?debug`,
the leak check, the benchmark command), the current state and the open questions are in `performance.md`; come here
for the numbers behind a decision, or before re-measuring something.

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

## Phase 0 device session (2026-12-09)

The audit's Phase 0 (#146), on the floor device: iPad 7th gen, iPadOS 18.7.12, Safari, build a96a265 (production), **portrait 810x977** (about 7% more pixels than landscape 1080x684, so the harder case), DPR 1 canvas, Hardcore on, zoom 1.8, `seed=echo1&depth=6`. Each reading is the 120-frame window after Reset, standing still unless noted. Whole-millisecond timers (Safari).

| Reading | frame p50 / p95 / max | `unacct` p50 / p95 | `render*` p50 / p95 | draws | jank >17.5 / >25 ms | Notes |
|---|---|---|---|---|---|---|
| A1 baseline | 17 / 19 / 27 | 13 / 15 | 1 / 1 | 62 | 18% / 2% | 3 lights drawn of 32, 549 particles, 29 effects |
| A2 CRT off | 17 / 18 / 19 | 13 / 14 | 1 / 1 | 56 to 59 | 13% / 0% | |
| A3 Bloom off | 17 / 20 / 27 | 13 / 15 | 1 / 2 | 50 to 51 | 16% / 2% | |
| A4 Lights off | 17 / 19 / 20 | 13 / 15 | 2 / 2 | 46 | 15% / 0% | |
| A5 Layer -entities | 17 / 18 / 21 | 13 / 15 | 0 / 1 | 18 | 10% / 0% | the entity layer is 44 of 62 draws |
| A6 after 20 pulses | 17 / 18 / 25 | 12 / 14 | 1 / 1 | 56 | 16% / 0% | 1,084 glow segments; a light-out rebuild happened before this reading |
| A7 after 20, Layer -lidar | 17 / 18 / 19 | 12 / 14 | 1 / 1 | 53 | 17% / 0% | 877 glow segments |
| Depth 1, after the map reveal | 17 / 19 / 22 | 13 / 15 | 1 / 2 | 32 | 20% / 0% | zoom 2.0 |

What this says:
1. **Default play (Hardcore on) holds 59 fps at Depth 6 on the iPad,** vsync-bound: frame p50 17 ms in every reading, 0 to 2% of frames over 25 ms. At zoom 1.8 only 2 or 3 lights are drawn, so the scene is much lighter than the 2026-12-01 to 12-03 baselines (Hardcore off, zoom 1, about 20 ms p50).
2. **No toggle moves the frame time** beyond the 1 ms timer noise. CRT off and Lights off save nothing measurable (PERF-4, PERF-3). Hiding the entity layer removes 44 draws and lowered the jank share once (18% to 10%), but other readings with everything on range 13% to 18%, so that is not a clear gain (PERF-1).
3. **`render*` does not climb with pulses here,** but 20 pulses mapped only 1,084 segments, far below the 8,800 of the phone reading where `render*` reached 7.4 ms. PERF-2 is untested at that scale: a full-cave reading (kill the last Stalker in a Hardcore cave, which maps it all) would settle it.
4. **Not measured:** the unmasked Modes entry at zoom 1, where many more lights are drawn. If it stays a mode (#139), a reading there is what could reopen PERF-3.

Calls: PERF-3 no-go (#156 closed, per the owner's rule). PERF-1, PERF-4, PERF-5 / PERF-7 / PERF-8 and PERF-2 parked: no frame cost to recover in default play (#149 to #152). RISK-2 not seen on entering a cave. The map-reveal edge expands round on the device (BUG-6's facet half not seen).
