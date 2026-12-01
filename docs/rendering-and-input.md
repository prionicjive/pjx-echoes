# Rendering, camera & input

Bloom/CRT, camera zoom, gamepad handling and the LIDAR pipeline (plus the contour overhaul's requirements).

## Bloom/CRT presets

- Bloom and CRT are ONE filter, `BloomCrtFilter` (`core/BloomCrtFilter.ts`): the same maths as pixi-filters' `AdvancedBloomFilter` followed by `CRTFilter`, applied in a single combine shader. Merging removes the CRT's separate full-resolution pass and intermediate texture; measured gain on the iPad 7th gen is about 1 ms (same-session A/B, `performance.md`). Pixel-compared against the old chain for every skin: max difference 1/255. The combine clamps to [0,1] after the bloom add, because the old chain's 8-bit intermediate texture did, and the CRT's vignette and scanlines act on that clamped colour.
- Only pixels above `threshold` bloom, so darks stay black.
- **The blur runs at half resolution** (`FiltersConfig.bloom.halfRes`): `BloomCrtFilter.setBlurResolution` makes the extract pass write a half-size texture (4-tap downsample: each full-resolution pixel is thresholded first, then averaged, so tiny bright pixels keep their energy), runs the same four Kawase passes there at a quarter of the pixel cost and upsamples in the combine. The pass offsets stay in SCREEN pixels (`halfPixelSize` 1), so the footprint and spread match the full-resolution glow; they just land on sub-texel positions of the coarser grid. Three half-resolution passes at `pixelSize` 2 (the first attempt) looked visibly boxier: Kawase blur is a stack of small squares and fewer passes make the footprint more square. This does NOT break the "never lower filter `resolution`" rule: the filter's own `resolution` stays 1, only its private intermediate textures are smaller.
- **The half-size textures use an EVEN logical frame** (rounded up). PIXI's filter vertex shader maps a quad to clip space with the output frame's logical width, but the viewport is rounded to whole texels, so an odd frame (535 -> 268 texels = 536 logical) is scaled by 268/535 instead of exactly 1/2 and later passes sample it off; the error compounded over the blur passes and drifted several pixels toward the bottom-right (any odd canvas dimension, e.g. an iPad Split View of 535x659 or a phone of 411x809, gave about 7 to 10 times the error of an even one). Do not pass the raw input frame size when allocating a smaller intermediate texture.
- Measured against the full-resolution glow (mean error on a 0-255 scale / worst pixel): hard-edged test scene 0.028 / 5; soft radial lights at 535x659 0.126 / 9 (full-resolution `[0,1,2]`, "Blur 3", is 0.63 / 76); odd 401x301 0.16 / 6. A cubic upsample was tried and measured no better, so the combine uses the plain bilinear read.
- The blur is Kawase with fixed contiguous `kernels` (`[0,1,2,3]`, set in `FiltersConfig`).
  Don't use auto `blur`/`quality` kernels: gappy offsets render as blocky repeating squares around lights.
- Skins vary bloom `threshold`/`bloomScale`/`enabled` and CRT params/`enabled`.
- PIXI ignores a filter's `enabled` flag inside a chain (it only skips the pass when every filter is off), so `World.applyFilterPreset` rebuilds `worldContainer.filters` from the enabled filters. A skin with `crt.enabled: false` really has no CRT; no enabled filter means no filter pass.
- PIXI already clips filter bounds to the viewport, so don't add `filterArea`.
- Never lower filter `resolution` (see the `CLAUDE.md` Gotchas); the canvas itself is deliberately DPR 1 (see `performance.md`).

## Camera zoom

- `CameraConfig.Zoom` has `minZoom`/`maxZoom`/`defaultZoom`, sensitivities, `smoothing` and `baseScale`.
- `CameraManager` owns `targetZoom`/`currentZoom`.
  - Zoom is eased exponentially.
  - It persists across level resets, not across reloads.
  - It sets `worldContainer.scale = baseScale * zoom`.
- **All camera math is in screen px** (`sprite * scale + container offset`).
  - The dead zone stays screen-sized, and zoom pivots about the screen center.
  - Screen→world is `(screen - container.xy) / (PPM * scale)`.
    The `Player.handleInput` context carries `scale`; swipe velocity is divided by it too.
  - `getCameraOffset()` is the visible area's top-left in **world px** (visible size = viewport / scale).
- The viewport-sized lightmap stays 1:1 with the screen:
  - `lightsContainer` gets `scale = 1/s` and position `-container.xy/s`.
  - `LightRenderPipeline` sets `tempLightmapContainer.scale = s` and culls with `viewport / s`.
  - Don't add `filterArea`.
- Input:
  - `InputManager` accumulates wheel/pinch as a log-space `zoomImpulse` (drained in `update()`/`clearState()`).
  - `ActionMapping` exposes `zoomImpulse`, `zoomRate` (keys `=`/`+`, `-`, gamepad RT/LT analog `buttonValues`, D-pad Up/Down) and `zoomReset` (`0`).
  - `World.updateFromInput` applies them only after the `flow.isInputLocked()` guard, so the intro, menu and level transitions ignore zoom.
  - **Focus loss:** window `blur` (target the window itself) and `visibilitychange` to hidden call `InputManager.releaseAll()`: `clearState()` plus held keys, whose keyups never arrive while unfocused (Alt-Tab with W held). Touch counting is kept, so a finger still down stays ignored until all lift.
  - `mouseup` listens on `window`, not the canvas, so a drag released off the canvas ends the attractor. It only acts while the pointer is down, so a stray mouseup (press begun on a DOM overlay) never fakes a release-stop.
- **Pinch:**
  - A second finger calls `beginPinch`: it silently cancels pointer/swipe/tap state (no `justReleased`) and sets `suppressUntilAllUp`.
  - Single-finger input stays ignored until *all* fingers lift, so a pinch never triggers swipe/attractor/double-tap LIDAR.
  - The canvas has `touch-action: none` and non-passive `wheel`/`touchmove` listeners.

## Gamepad support

- Native Gamepad API, polled in `InputManager` (standard mapping).
- The left stick is deadzoned (`Config.Movement.Gamepad.stickDeadzone`) and rescaled to 0..1 magnitude, so gentle tilts move slowly.
- Buttons use `justPressed` edge detection.
- A gamepad stick takes precedence over WASD for `moveVector`.
- **Snap-back filter:**
  - `Player.applyDirectionalForce` re-aims velocity at *any* non-zero stick direction (intensity only scales force).
    So the thumbstick springing through center on release would reverse the ball.
  - `InputManager.isStickSnapBack` opens a short window (`Gamepad.SnapBack` in `MovementConfig`) after a rapid drop toward center.
  - During it, opposite-direction readings below `maxMagnitude` are zeroed; a stronger push or window expiry resumes input.
  - Its state is reset in `clearState()`.

## LIDAR

- **Pipeline.** `LidarManager.fire()` creates a `LidarPulse`, whose constructor runs the pure scan once: `scanLidar()` (`lidar/LidarScan.ts`) casts 360 rays through `SpatialGrid.raycast` and returns per-ray `hitT` / `hitEdge` plus the glows (one per pair of neighbouring rays on the same wall edge, sorted by trigger radius). The pulse then only expands the wavefront, hands glows to the manager as the radius passes them (`drainNewGlows`) and draws the arc over the rays still open (`findOpenArcRuns()`). With `LidarConfig.glowDuration` 0 the manager strokes each glow once into retained chunks (`GlowChunkPacker`). Scan internals, the tie rule and benchmarks: `performance.md`.
- **Behaviour pinned on purpose**, quirks included: the first and last groups are merged when they hit the same edge, even across rays that hit nothing (the glow then bridges that gap along the edge); an edge hit by a single ray gets a 10 cm glow; a wall exactly at `maxRadius` is not tagged. `LidarScan.golden.test.ts` fails on any change; update it only for an intended one.

### Contour LIDAR overhaul (next: feat/contour-lidar-overhaul)

Design requirements for the curve-aware rewrite. Not built yet; names below are descriptive, not code.

- **Reveal state is covered intervals per contour piece.** For each piece (line or arc of a contour loop), keep a sorted, merged list of covered parameter intervals. A pulse adds coverage; nothing is stored per pulse, so memory and draw cost are bounded by the cave's pieces, not by how many times the player fires (today every pulse adds about 285 glows for the rest of the level).
- **Mapping hits.** The scan already returns, per ray, the edge index (`hitEdge`) and distance (`hitT`). The contour output maps an edge to its piece (`pieces[edgePiece[e]]`, with `edgeStart` / `edgeCount` giving the hit's position along the piece's tessellation). Two neighbouring rays that hit the same piece cover the interval between their hits; whether coverage may bridge rays that hit nothing (today's wrap merge does) is a decision for the overhaul, not something to inherit by accident.
- **Drawn into persistent Graphics.** Covered intervals are drawn into Graphics that persist across frames, and only pieces whose intervals changed are redrawn. Curves are traced as chords, never stroked PIXI arcs (CLAUDE.md gotcha). The wavefront still decides when coverage appears (trigger radius per covered stretch).
- **Open questions for that branch:** per-interval colour (today each glow keeps the depth colour of the pulse that made it), how the result relates to the Sentry map reveal (same pieces, same trace path), and keeping the glow-ups visually identical to now unless the change is intended.
