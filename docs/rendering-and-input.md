# Rendering, camera & input

Bloom/CRT, camera zoom, gamepad handling and the LIDAR pipeline (contour walk, coverage).

## Bloom/CRT presets

- Bloom and CRT are ONE filter, `BloomCrtFilter` (`core/BloomCrtFilter.ts`): the same maths as pixi-filters' `AdvancedBloomFilter` followed by `CRTFilter`, applied in a single combine shader. Merging removes the CRT's separate full-resolution pass and intermediate texture; measured gain on the iPad 7th gen is about 1 ms (same-session A/B, `perf-history.md`). Pixel-compared against the old chain for every skin: max difference 1/255. The combine clamps to [0,1] after the bloom add, because the old chain's 8-bit intermediate texture did, and the CRT's vignette and scanlines act on that clamped colour.
- Only pixels above `threshold` bloom, so darks stay black.
- **The blur runs at half resolution** (`FiltersConfig.bloom.halfRes`): `BloomCrtFilter.setBlurResolution` makes the extract pass write a half-size texture (4-tap downsample: each full-resolution pixel is thresholded first, then averaged, so tiny bright pixels keep their energy), runs the same four Kawase passes there at a quarter of the pixel cost and upsamples in the combine. The pass offsets stay in SCREEN pixels (`halfPixelSize` 1), so the footprint and spread match the full-resolution glow; they just land on sub-texel positions of the coarser grid. Three half-resolution passes at `pixelSize` 2 (the first attempt) looked visibly boxier: Kawase blur is a stack of small squares and fewer passes make the footprint more square. This does NOT break the "never lower filter `resolution`" rule: the filter's own `resolution` stays 1, only its private intermediate textures are smaller.
- **The half-size textures use an EVEN logical frame** (rounded up). PIXI's filter vertex shader maps a quad to clip space with the output frame's logical width, but the viewport is rounded to whole texels, so an odd frame (535 -> 268 texels = 536 logical) is scaled by 268/535 instead of exactly 1/2 and later passes sample it off; the error compounded over the blur passes and drifted several pixels toward the bottom-right (any odd canvas dimension, e.g. an iPad Split View of 535x659 or a phone of 411x809, gave about 7 to 10 times the error of an even one). Do not pass the raw input frame size when allocating a smaller intermediate texture.
- Measured against the full-resolution glow (mean error on a 0-255 scale / worst pixel): hard-edged test scene 0.028 / 5; soft radial lights at 535x659 0.126 / 9 (full-resolution `[0,1,2]`, "Blur 3", is 0.63 / 76); odd 401x301 0.16 / 6. A cubic upsample was tried and measured no better, so the combine uses the plain bilinear read.
- The blur is Kawase with fixed contiguous `kernels` (`[0,1,2,3]`, set in `FiltersConfig`).
  Don't use auto `blur`/`quality` kernels: gappy offsets render as blocky repeating squares around lights.
- Skins vary bloom `threshold`/`bloomScale`/`enabled` and CRT params/`enabled`.
- PIXI ignores a filter's `enabled` flag inside a chain (it only skips the pass when every filter is off), so `PostFx.applySkin` rebuilds `worldContainer.filters` from the enabled filters. A skin with `crt.enabled: false` really has no CRT; no enabled filter means no filter pass.
- PIXI already clips filter bounds to the viewport, so don't add `filterArea` to the world chain (Hardcore Mode's entity filter is the one exception, see "Hardcore Mode" below).
- Never lower filter `resolution`: PIXI renders the whole `worldContainer.filters` chain at the *minimum* `resolution` of its filters (even disabled ones), so a lower value softens the entire world and makes it shimmer when the camera moves (`configInvariants.test.ts` enforces 1). CRT `noise` is added to every pixel including black, so it stays low (0.087) to keep darks crisp. The canvas itself is deliberately DPR 1 (see `performance.md`).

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

- **Menu mode:** while the intro / pause menu is open `World.update` keeps polling the pad (`pollMenuInput`) and feeds `MenuPad` (`input/MenuPad`), which emits `MenuIntent`s.
  - D-pad (12-15) and the Left Stick share one direction channel. The stick is quantised to its dominant axis with hysteresis (`Config.Intro.nav`: engage 0.5, release 0.3).
    A first move is immediate, then it repeats after `repeatDelayMs` every `repeatIntervalMs`.
  - A (0) confirms, B (1) goes back, Start (9) is `start`; all fire once per press.
  - **`MenuPad.arm()` runs on the frame the menu opens**, with whatever is held at that moment as its baseline. The Start press that paused the game is still down a frame later and would otherwise count as a new press and resume at once. Held buttons and a tilted stick must return to neutral first. `InputManager.clearState()` keeps the button baseline, so it never synthesises an edge either.
  - **A reconnect re-arms too:** a pad that disconnects and comes back takes its first connected frame as the baseline, so A held through a Bluetooth wake is not a press. The first connection is not re-armed: browsers expose a pad only after a button press, and that press (Start on the boot screen) must count.
  - In play, Start is `ActionBindings.pause` (with Esc).
- **Audio on a pure-gamepad boot:** `AudioManager.nudge()` only resumes the context. It counts the press as a gesture (so music can start) once the context is really running; otherwise nothing happens and nothing throws, and the first click / key unlocks audio as before.
- **Quick taps:** a key that goes down and up within one frame keeps its `justPressed` edge (`InputManager`), so a short Esc / Space / M tap is not lost.

## LIDAR

- **Pipeline.** `Level` builds a `LidarSurface` once (`lidar/LidarSurface`: the contour edges with their loop, neighbours and arc-length position, sharing the level's collision data). `LidarManager.fire()` creates a `LidarPulse`, whose constructor runs the pure scan once: `scanLidar()` (`lidar/LidarScan.ts`) casts 360 rays through `SpatialGrid.raycast`, keeps per-ray `hitT` / `hitEdge`, and turns the hits into **stretches**: arc-length intervals of one loop, sorted by trigger radius. The pulse's pure `LidarWavefront` then expands the radius and hands stretches to the manager as it passes them (`drainNewStretches`); when it reaches `maxRadius` every remaining stretch is due, so a trigger an ulp past the reach can't be dropped (triggers are also clamped to `maxRadius` in the scan). The pulse itself only draws the arc over the rays still open (`findOpenArcRuns()`). Scan internals and quality numbers: `performance.md`; benchmarks: `perf-history.md`.
- **Which wall a pulse reveals.** Each pair of neighbouring rays (including the last and the first) is handled on its own:
  - *Joined:* both rays hit the same loop, and the wall between the hits faces the origin all the way (seen from the origin, its angle only moves from one ray towards the other) and does not cross the second ray before its hit. All of that wall is revealed, however many contour edges it spans. This is what lights curves continuously: arc chords are ~0.16 m, shorter than the ray spacing beyond ~9 m, so grouping hits by edge index (the old scan) left most of a curve as isolated dashes.
  - *Not joined* (a depth jump, a ray that hit nothing, another loop, a wall that turns away): the nearer hit's wall is followed towards the other ray until it turns away (its silhouette), reaches the other ray's direction or `maxRadius`; the farther hit's wall is followed back only until the direction where the nearer wall stopped, since the rest is in its shadow.
  - Rays that hit nothing are never bridged; a wall exactly at `maxRadius` is not tagged. A single hit is followed both ways to its silhouettes (no fixed-size dash).
  - *Grazing walls unroll:* a stretch whose distance from the origin varies by more than `LidarConfig.maxRadialSpan` (0.5 m; a wall nearly parallel to the rays, where 1° rays hit metres apart, e.g. the Practice 1 hallway) is cut into equal arc-length pieces at most that long, each triggered by its own farthest point, so it appears just behind the crest instead of in ray-pair chunks. The revealed wall is the same (tested against an unsplit scan).
  - Known limit: a corner narrower than the 1° ray spacing that pokes between two rays that both hit the wall behind it is not seen, so that wall is drawn through its shadow (0.06% of the drawn length on the test caves).
- **Coverage, first colour wins.** With `LidarConfig.glowDuration` 0 (shipped), `LidarManager` claims each stretch in a `LidarCoverage` (sorted, merged arc-length intervals per loop) and strokes only the parts no earlier pulse revealed, once, into retained chunks (`GlowChunkPacker`). So a stretch of wall keeps the depth colour of the first pulse that revealed it, firing again from the same place draws nothing, and the glow count is bounded by the cave's walls instead of growing with every pulse. Coverage is cleared in `LidarManager.reset()` (and rebuilt when a pulse fires on a new surface). With a positive `glowDuration` every stretch becomes its own fading glow and there is no coverage (split grazing walls then give one glow per `LidarConfig.maxRadialSpan` piece, unbounded across pulses).
- **Drawing.** `traceGlow()` turns an interval into a polyline along the loop's vertices (curves as chords, never stroked PIXI arcs; CLAUDE.md gotcha), each point coloured by its distance from the pulse origin and pushed half a stroke width toward open space along the wall normal (averaged at vertices). `EdgeGlowSegment` strokes it one sub-segment at a time.
- **Pinned.** `LidarScan.golden.test.ts` pins the stretches of 3 caves x 3 origins (rounded to 1 µm, order within exact trigger ties ignored, so Node 22 and 25 agree); update it only for an intended change. The rays themselves still match the pre-#54 scan bit for bit (`LidarScan.test.ts`).
- **Sentry Echoes** (a Modes drawer modifier; behaviour: gameplay-systems.md): `EdgeRevealLayer` draws its fading purple pings in `lidarContainer` too, so Hardcore Mode leaves them unmasked like LIDAR. They reuse `LidarSurface` (`traceLoopInterval`) but never `LidarCoverage`: a ping neither claims wall nor blocks a later LIDAR glow. One additive Graphics, attached once and re-stroked only while pings live (one stroke per traced line).
- **Not done here:** the Sentry map reveal still strokes every loop on its own path (`MapRevealLayer`); it could reuse the same loops and coverage if the two should ever merge.
- **`?debug` render toggles** (`performance.md`, "Debug overlay"): DEBUG-row buttons Wall Rim, Wireframe, Map Reveal (hides the reveal through `renderable`) and Hardcore (the persisted Hardcore Mode, see below; not a debug flag). Gameplay never reads them without `?debug`.

## Hardcore Mode (soft player-view mask)

- **State:** `ModeSettings` (`storage/ModeSettings`, pure, injected store) holds `hardcore`, persisted through `SafeStorage` under `pjx-echoes:settings:v1`, default off. `World.modeSettings` is what the intro's Modes drawer (`ModesDrawer`, docs/ui-and-flow.md) binds to: read with `isOn()` (or the `hardcore` getter), write with `set()` (no-op and no event when unchanged; `setHardcore()` / `toggleHardcore()` delegate to it), listen with `onChange()`. A new modifier is a `ModeSettingsData` boolean plus a `Config.Intro.modes` row, not a new per-flag setter. The `?debug` Hardcore button calls `toggleHardcore()`, so it persists and syncs with the drawer both ways.
- **Lightmap:** with Hardcore on, `LightRenderPipeline` draws normal play's lights, but only inside the player's view. Lights overlapping the player light are drawn at full strength, clipped to its polygon. Then one `'erase'` sprite with `GraphicsUtils.getLightVisibilityEraserTexture()` keeps them whole out to 60% of the player light's radius and fades them to 0 at the radius, on the entity mask's own curve (`HardcoreMask.lightVisibility`; the canvas stops come from `visibilityEraserStops()`). Then the player light is drawn over them (normal blend, on top, as in normal play, where the player spawns last). So torches, Sentries, Antis, exits and switches glow as in normal play near the player, and vanish at the same edge as entities (owner's call, 2026-12-05; it replaced a linear d / r falloff that left them barely visible). Same polygons as normal play: no extra raycast, and no allocation beyond normal play's own (`LightManager.getAllLights()` copies its list each frame either way; the overlap list is a reused scratch array). With no player light, or with the `?debug` Lights toggle off, the lightmap is cleared (`clearLightmap()`) rather than showing every light or a stale frame.
- **Entities:** `MaskingSystem.setEnabled()` puts one `LightFalloffFilter` on `StageLayers.entityContainerGroup` (pre / main / post entity layers). It samples the lightmap through `FilterSystem.calculateSpriteMatrix(lightmapSprite)` (like PIXI's MaskFilter), so camera zoom, resize and nesting under `BloomCrtFilter` all map correctly, and takes `smoothstep(maskFadeStart, maskFadeEnd, max(r, g, b) / peak)` (`Config.Hardcore`), where `peak` is the player light's current centre brightness (`HardcoreMask.lightmapPeak`, read through `LightRenderPipeline.getHardcorePeak()`). Normalising matters: the player light spawns at any alpha in 0.1..0.9 and the Anti sting dips it to 45%, and an absolute threshold dimmed the orb there; now entities are opaque out to 60% of the radius at every alpha, and radius flicker / sting still move the edge (pinned in `HardcoreMask.test.ts`, the JS twin of the shader line). Not PIXI's sprite alpha mask: that multiplies by the mask's red channel (wrong for blue / green skins) and the 0.6-peak gradient would never reach full opacity.
- **Filter area:** every frame, after the lightmap is drawn, `World.update` calls `MaskingSystem.clipToLight()`, which sets the group's `filterArea` to the player light's bounding box plus 4 px (`HardcoreMask.lightFilterArea`, reusing one `Rectangle`). The Hardcore lightmap is black outside that box, so PIXI renders and shades only the box instead of the whole screen, and skips its per-frame bounds walk over the entity tree (Hardcore on measured about 2 ms on the iPad without it). With no player light, or a box that misses the view, `filterArea` goes back to automatic bounds: PIXI skips a filter whose on-screen area is empty and draws its content **unmasked**, so never pass an off-screen box.
- **Unmasked:** `lidarContainer`, `mapRevealContainer`, walls and UI are siblings of the group: LIDAR glows, Sentry Echoes pings and the Sentry reveal persist.
- **Off:** no filter on the group (the effect is removed, not disabled), the normal light path, nothing per frame; the OG capture runs with fresh storage, so it is always off. The filter, eraser sprite and textures are page-lifetime and survive level resets and resizes (the filter re-reads `lightmapSprite.texture` on every apply).
