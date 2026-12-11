# Echoes: unified audit and plan (final)

**Status: source of truth.** Use this document to define issues and to record gameplay enhancements. It specifies the decided work. Where each item came from, and how the two audits compared, is in the appendices.

Built on 2026-12-09 from two independent read-only audits of commit `f7c8014`, one by Gemini Carbon and one by Claude Fable, and one merge of them by each model. Both merges are kept in `docs/audits/archive/` as historical records, unchanged apart from a superseded banner and link paths. Appendix A is the provenance; Appendix B maps every original ID to its ID here.

**The code has not moved.** No runtime code under `src/`, `public/` or `scripts/` changed between `f7c8014` and 2026-12-09: only [docRefs.test.ts](../../src/testing/docRefs.test.ts) and the four comment fixes in AGENT-4, none of which moves a line this document links to (checked with git). The findings describe the current code.

**Using this for issues.**

- An issue cites the ID from this document (`BUG-3`, `PLAY-10`). Section 10 lists every ID with the plan item that schedules it and what it waits on.
- The IDs here are the same as in the archived Claude merge. The archived Gemini merge reuses the same prefixes with different numbers (its BUG-4 is BUG-5 here), so never cite an ID from that file; Appendix B maps them.
- The archived Gemini merge still contains two-thumb touch proposals. They are rejected (O-1) and must not be built.
- New enhancements go in as a new row with the next free number in their family (`JUICE-18`, `PLAY-13`), a line in the plan (section 8.6) and a row in section 10. New owner decisions go in section 9.
- All open decisions were answered by the owner on 2026-12-09 (section 9.1). Section 9.2 holds only the follow-up work those answers create.
- [docRefs.test.ts](../../src/testing/docRefs.test.ts) checks every backticked dotted name and call in this file against `src/`, so a rename that leaves this document stale fails `npm run check`. Write names that do not exist yet (proposed APIs) without backticks, or as a single word without a dot or call parentheses.

## How to read this

**Evidence** says how well an item is supported:

| Evidence | Meaning |
|---|---|
| Measured | A test run or probe produced it: an `npm run check` run and a probe of 1,050 generated caves. |
| Code | Read from source. "Re-checked" means the merge re-read those lines in `f7c8014` and they say what the item claims. A re-check confirms the mechanism in code, not the effect on a device. |
| Estimate | A number reasoned from code with no reading behind it. **Every millisecond figure is an estimate**; there are no iPad measurements behind any item. |
| Judgment | A call about feel, tone or taste. |

**IDs.** Items have unified IDs (`BUG-`, `RISK-`, `ARCH-`, `AGENT-`, `PERF-`, `JUICE-`, `FEEL-`, `PLAY-`). Original audit IDs are mapped in Appendix B.

**Files and lines.** File references link to the source. Line numbers, and the line anchors in the links, are valid at `f7c8014`.

---

## 1. Direction in force

These override everything below. Section 9 is the dated log of every decision.

### 1.1 Owner direction

| # | Direction |
|---|---|
| O-1 | **No two-thumb touch controls, ever (red line).** Touch play is one finger: hold to steer, flick to swipe, double-tap for LIDAR. Any proposal that needs a second finger for play is rejected, and finding one is reported to the owner at once. **Scope (2026-12-09):** touch screens only; a gamepad uses both thumbs by nature. **Pinch zoom stays (2026-12-09):** it is a zoom gesture, not a play control, and the only way to zoom on touch. A second finger starts the pinch and suspends steering until all fingers lift ([rendering-and-input.md:41-43](../rendering-and-input.md)). |
| O-2 | **Nothing customizable is gated behind gameplay.** Skins, sonar looks and any other customization are always free to choose (PLAY-9). |
| O-3 | **Control schemes.** Touch keeps the instant direction change; whether letting go keeps inertia is playtested (FEEL-6). Gamepad and mouse get selectable schemes, existing and thrust (FEEL-5), so feel is settled by playing. Turn-rate steering is parked (FEEL-3). |
| O-4 | **Sentries and HUD.** Every Sentry must be caught for the map reveal (PLAY-10). No Sentry pips (PLAY-11). The depth shows on the pause screen only (PLAY-12). |
| O-5 | **One loadout on the menu (2026-12-10).** The intro's light / skin picker goes: it suits experimenting but works against the minimal, understated identity. Cool Cyan is the look everyone plays (UI-1, #178). Customization returns in a later release (1.1.0), out of the way, on a dedicated screen (UI-2, #179), still free under O-2. |

### 1.2 Locked product decisions

From the "Locked Product Decisions (2026-12-08)" in the Gemini merge, which the owner merged to `main` (PR #131).

| # | Decision |
|---|---|
| L-1 | **Hardcore is the default experience; Wander Mode is "Free Play".** Today's Hardcore behaviour becomes default play: entities hidden outside the player's light by `LightFalloffFilter` while LIDAR and map reveals stay unmasked, `HardcoreConfig.startZoom` 1.8, `HardcoreConfig.clearZoom` 1.3, and the whole cave mapped when the last Stalker dies (`Level.revealCleared`). Wander Mode (PLAY-1) is the pressure-free mode in the Modes drawer. Today's unmasked play stays as a Modes entry (2026-12-09). Hardcore render-path work (PERF-6, RISK-2) becomes main-path work. |
| L-2 | **Prototype diegetic health-ring notches** behind a toggle and judge them on a tablet (JUICE-15). |
| L-3 | **One organic exit sanctuary with K non-entrapped switches** (PLAY-4, section 8.7). It replaces the square gate cages and the multi-exit caves, with a strict gate-blocked BFS rule that no switch is ever inside or behind any gate. |

---

## 2. Baseline: what is solid

**Build health (measured).** `npm run check` passes on `f7c8014`: tsc 0 errors, 841 tests pass and 3 are skipped, knip is clean, the build succeeds (33 precache entries, 2041 KiB).

**Strong seams.** Keep these as they are.

| Seam | Modules | Why it works |
|---|---|---|
| Pure algorithmic core | `GameFlow`, `FixedStepClock`, `CaveContourUtils`, `SpatialGrid`, `LidarScan`, `LidarCoverage`, `LightPolygon`, `NavGrid`, `StalkerBrain`, `DebugReadout` | Deterministic inputs and outputs, zero-allocation hot paths, a Node test suite of about 3 s with no PIXI mocks. |
| Symmetric level lifecycle | `LevelLifecycle`, `AnimationSlot`, `LeakCheck` | Forward attach, reverse detach, and promise-settling animation cancellation prevent orphaned PIXI, GSAP and Planck state across level swaps. |
| Contact routing and input intent | `ContactRouting`, `ActionMapping`, `MenuNav`, `MenuPad` | Raw device polling is separate from game and menu intent. Symmetric mask checks catch missing physics pairs at test time. Entity factories and contact routing are table-driven and tested. |
| Deferred physics destruction | `PhysicsManager` | Correct against Planck's rule about destroying bodies inside a step. |
| Flow and clock | `GameFlow`, `FixedStepClock` | Refusals are centralized; a restart re-arms the same cave. |
| On-device debug discipline | `DebugOverlay` | Buttons only, zero cost without `?debug`. |
| Agent documentation | CLAUDE.md "Extending" recipes, the seeded-RNG-order warning, [docRefs.test.ts](../../src/testing/docRefs.test.ts) | Precise recipes; the RNG warning prevents silent cave changes; stale backticked symbols fail a test. |

**Checked and found fine.** Do not spend time here.

- Audio: each SFX is a cached `Howl` built once per name; music is streamed.
- Particles: pooled `ParticleContainer`s, a capped pool, recycled bursts. The per-particle tint path does not allocate (`ColorUtils.rgbToBgr` does not allocate). All particle textures come from one spritesheet.
- Sentry map reveal: two static strokes with GSAP-driven alpha, not per-frame geometry (but see BUG-6 for two defects inside it).
- [Light.ts](../../src/light/Light.ts) is sound apart from the small allocation notes in PERF-8.

**Closed performance decisions.** Per [performance.md](../performance.md), reopen only with new readings: DPR 1, filter resolution 1, lightmap at 1.0x (no half-res lightmap), four Kawase bloom passes (fewer rejected on looks), hard bloom threshold, particle-count tuning, and `PIXI.Mesh` lights (T12; PERF-3 is built only if a reading shows its cost).

**Measurement constraint.** Safari does not expose GPU timer queries to web pages. Measure with frame time and the existing `?debug` A/B toggles.

---

## 3. Architecture and structural health

The structure is healthy. The friction is a half-finished migration, a duplicated LIDAR path, and seams that upcoming work (special surfaces, a trail power, #118) will press on.

| ID | Sev | Area and files | Issue | Evidence |
|---|---|---|---|---|
| ARCH-1 | High | **Special surfaces vs the `TileKind` recipe.** [TileKind.ts](../../src/utils/TileKind.ts), [CaveContourUtils.ts:47-166](../../src/utils/CaveContourUtils.ts#L47-L166), [PhysicsUtils.ts:78-87](../../src/utils/PhysicsUtils.ts#L78-L87), [StageLayers.ts:265-291](../../src/core/StageLayers.ts#L265-L291) | CLAUDE.md says a special surface is "a `TileKind` value and its `isSolid()` answer". That breaks for real surfaces. **Wall surfaces** (bouncy crystal, LIDAR-absorbing moss, destructible rock): `buildCaveContours` merges collinear edges and discards the source tile and its kind, and `createChainsBodyFromLoops` makes one Planck fixture with uniform restitution per closed loop, so physics, lighting and LIDAR cannot tell which tile a wall segment came from. **Floor surfaces** (ice, mud, light drain, boost, silent floor): there is no floor render layer (the floor is empty black under the lights), no per-step tile query in `Player.fixedUpdate`, and `NavGrid` is an unweighted BFS with no traversal costs. | Code, not re-checked |
| ARCH-2 | High | **Trail and sonar are coupled to render objects.** [Player.ts:342-348](../../src/entities/Player.ts#L342-L348), [ParticleEffect.ts](../../src/particles/ParticleEffect.ts), [LidarScan.ts](../../src/lidar/LidarScan.ts), [EdgeGlowSegment.ts](../../src/lidar/EdgeGlowSegment.ts), [LidarManager.ts:189-257](../../src/lidar/LidarManager.ts#L189-L257), [LidarConfig.ts](../../src/config/LidarConfig.ts) | (a) **Trail:** a Sentry pickup mutates `particleEffect.template.maxAge` directly in `Player.onPickup`, and trail points exist only as pixel-space particle views. Any trail power needs a pure, physics-stepped `TrailHistory` ring buffer in meters, never gameplay queries against visual particles. (b) **Sonar (#118):** `LidarScan`, `LidarPulse`, `EdgeGlowSegment` and `LidarManager` import the static `LidarConfig` instead of taking a style preset. (c) **Two glow modes:** setting `glowDuration > 0` ("wall cling") bypasses `LidarCoverage` and `GlowChunkPacker` and falls back to the per-frame full re-stroke path that previously dropped mobile to 31 fps. The two paths must be kept in sync, which doubles what an agent has to reason about. | Code |
| ARCH-3 | Med-High | **Mixed anchors.** [BaseEntity.ts:140-160](../../src/entities/BaseEntity.ts#L140-L160), [Player.ts:305-307](../../src/entities/Player.ts#L305-L307), [Sentry.ts:84-87](../../src/entities/Sentry.ts#L84-L87), [Light.ts:90-99](../../src/light/Light.ts#L90-L99), [Stalker.ts:75-85](../../src/entities/Stalker.ts#L75-L85) | Physics bodies, lights, the Stalker halo and particles are center-anchored. `BaseEntity.buildSprite` leaves entity sprites top-left anchored, so every sync needs `(pose - radius) * PPM`. Callers in `World`, `CameraManager` and `WorldDebugProbe` then treat `player.sprite.x/y` as the center (this is BUG-2). Also `Player.update` and `Sentry.update` assign `sprite.rotation = pose.angle` on a top-left-anchored sprite: harmless only because friction is 0 today; any surface with friction would swing the sprite around its corner. Note that CLAUDE.md documents top-left sprites as the convention ("Bodies are centered, sprites top-left"), **Decided (2026-12-09):** center-anchor all entity sprites now (plan item 1.2) and update the CLAUDE.md gotcha ("Bodies are centered, sprites top-left") in the same change. | Code, re-checked for Player, World, CameraManager |
| ARCH-4 | Med | **One-sprite `BaseEntity` and hardcoded `LevelSkeleton` arrays.** [BaseEntity.ts:40-95](../../src/entities/BaseEntity.ts#L40-L95), [Stalker.ts:75-85](../../src/entities/Stalker.ts#L75-L85), [LevelSkeleton.ts:4-11](../../src/level/LevelSkeleton.ts#L4-L11) | `BaseEntity` assumes one sprite, at most one body, one light and one particle effect. The first new enemy (`Stalker`) already worked around it: it inserts its halo with `parent.addChildAt(...)` and overrides `destroy` / `gentlyDestroy` by hand. Multi-part enemies, direction indicators and stateful hazards will fight the base class. `LevelSkeleton` hardcodes one named array per entity type instead of generic typed spawn lists. | Code, not re-checked |
| ARCH-5 | Med | **Half-finished singleton migration.** [BaseEntity.ts](../../src/entities/BaseEntity.ts) constructor, [CollisionDispatcher.ts](../../src/core/CollisionDispatcher.ts) (about 8 calls), [Level.ts:358-374](../../src/level/Level.ts#L358-L374) | `LevelContext.services` was introduced to replace `.instance`, then stalled. Inside [Level.ts](../../src/level/Level.ts), `killStalker` uses `this.services.particles` and, 11 lines later, `spawnGateDissolve` calls `ParticleEffectManager.instance`. Entities cannot be built in a test without the singletons. No guardrail enforces CLAUDE.md's rule "no new `.instance` call under `entities/`". | Code (dispatcher calls re-checked) |
| ARCH-6 | Med | **`SkinManager` owns campaign progress.** [SkinManager.ts:5-81](../../src/core/SkinManager.ts#L5-L81) | A cosmetics singleton stores `levelsCompleted` and `lastSeed`. Split a `SaveProgress` out of it. | Code, re-checked |
| ARCH-7 | Med | **Player health lives in `Light.options.baseRadius`.** [Player.ts:258-270](../../src/entities/Player.ts#L258-L270), [Light.ts:131-138](../../src/light/Light.ts#L131-L138) | Works while only torches, stings and the linear fade exist. It will collide with any temporary radius modifier (darkness zones, flares, reflective water, spending light on a power). Canonical health should be a pure `PlayerHealth` state on `Player` that drives the light's target radius. CLAUDE.md currently documents the light radius as the health, so this is a deliberate design being questioned, not an accident. | Code |
| ARCH-8 | Med | **[World.ts](../../src/core/World.ts) coordinator size.** [World.ts](../../src/core/World.ts) (683 lines) | `World` holds about 30 fields and wires 15+ subsystems. Extracting a `CaveSession` (current `Level`, `Player`, cave depth, cave summary, `checkLightOut`, `onStalkersCleared`) would reduce it to a loop and lifecycle shell. | Judgment |
| ARCH-9 | Low | [World.ts](../../src/core/World.ts) `updateFromInput` | The early return skips `inputManager.update()` when there is no player. Practically unreachable. | Code |
| ARCH-10 | Low | [LightManager.ts](../../src/light/LightManager.ts) `getAllLights()` | `Array.from` every frame. Allocation churn, not a correctness problem (see PERF-8). | Code |

---

## 4. AI-agent maintainability

Claude Code writes about 95% of changes, so the goal is blast-radius isolation, readable failure diffs and truthful local context.

| ID | Issue | Where | Why it slows or trips an agent, and the fix | Evidence |
|---|---|---|---|---|
| AGENT-1 | **One RNG stream, opaque golden hashes** | [LevelBlueprint.ts:44-66](../../src/level/LevelBlueprint.ts#L44-L66), [blueprintGolden.test.ts:43-79](../../src/testing/blueprintGolden.test.ts#L43-L79) | One `RandomGenerator` feeds map, spawn, exits, switches, colours, torches, Sentries and Stalkers. Touching any draw shifts everything downstream and breaks the inline SHA-256 pins, and from a hash diff an agent cannot tell a real placement break from a one-draw shift. **Spec (decided 2026-12-09):** fork a deterministic sub-generator per pass (`${seed}/map`, `${seed}/exits`, `${seed}/surfaces`, ...), as [Level.ts:165](../../src/level/Level.ts#L165) already does for Stalkers, in the same change as the sanctuary redesign (plan item 1.11), so every cave is regenerated once. All golden pins move and `OG_SEED` is re-verified in that change. | Code |
| AGENT-2 | **12-file ripple to add one entity** | CLAUDE.md "Add an entity", [EntitySpawn.ts](../../src/level/EntitySpawn.ts), [EntityFactories.ts](../../src/level/EntityFactories.ts), [EntitiesConfig.ts](../../src/config/EntitiesConfig.ts) | The checklist has about 12 touchpoints, and an agent spends context hopping between them. Consolidating a definition (preset, spawn descriptor, factory, ASCII char) into one registry module per entity would cut the edit surface by more than 60% (estimate). The checklist itself is accurate; the cost is its length. | Judgment |
| AGENT-3 | **No physics-level tests** | CLAUDE.md Tests, [CollisionDispatcher.ts](../../src/core/CollisionDispatcher.ts), [Player.ts](../../src/entities/Player.ts) | `Player` and `CollisionDispatcher` have no tests, and that is where BUG-2, BUG-3, BUG-8 and BUG-9 sit. **Decided (2026-12-09):** keep the CLAUDE.md rule (no Planck stepping in Vitest) and test pure helpers extracted from these files. A small headless physics-contact suite is reconsidered only if contact bugs keep slipping through. | Judgment |
| AGENT-4 | **Doc drift that passes [docRefs.test.ts](../../src/testing/docRefs.test.ts)** | [docRefs.test.ts](../../src/testing/docRefs.test.ts) and several docs and comments | The test checks that backticked symbols exist, not that the prose is true. Stale claims: (1) [performance.md:46](../performance.md) and [LightRenderPipeline.ts:187](../../src/core/LightRenderPipeline.ts#L187) say culled `DynamicLight`s expose stale polygons through `getPolygon()`, but [Light.ts:314](../../src/light/Light.ts#L314) sets `polygonCount = 0` (code side re-checked). **Fixed on 2026-12-09:** all six, in [performance.md](../performance.md) and the comment at [LightRenderPipeline.ts:187](../../src/core/LightRenderPipeline.ts#L187), the `setBlurResolution` docstring, the `lerpFactor` comment, the `T S K` line in [gameplay-systems.md](../gameplay-systems.md), the [StageLayers.ts](../../src/core/StageLayers.ts) header and [README.md:19](../../README.md). What stays open is the gap itself: the test checks names, not prose. (2) The `BloomCrtFilter.setBlurResolution` docstring tells callers to pass `pixelSize = downscale` and one fewer kernel pass, the configuration [FiltersConfig.ts:37-44](../../src/config/FiltersConfig.ts#L37-L44) rejects as boxy (it ships `halfKernels: [0, 1, 2, 3]` at `halfPixelSize` 1). (3) [CameraConfig.ts:2](../../src/config/CameraConfig.ts#L2) documents `lerpFactor: 1.5` as "0 = slow, 1 = instant", but [CameraManager.ts:194](../../src/core/CameraManager.ts#L194) uses it as a per-second rate, `moveX * lerpFactor * deltaTime` (re-checked). (4) [gameplay-systems.md:24](../gameplay-systems.md) still shows `T A S K counts`; the Anti entity (`A`) was removed and `FlowLabels.caveDebugLine` in [FlowLabels.ts](../../src/core/FlowLabels.ts) prints `T S K` (doc side re-checked). (5) [StageLayers.ts:14-15](../../src/core/StageLayers.ts#L14-L15) still describes Hardcore's mask as a `Graphics` polygon mask. (6) [README.md:19](../../README.md) calls Sentries "bouncing enemies"; they are harmless collectibles (re-checked). | Code, partly re-checked |
| AGENT-5 | **Guardrails match patterns, not invariants** | [architecture.test.ts:128-183](../../src/testing/architecture.test.ts#L128-L183), [sourceGraph.ts](../../src/testing/sourceGraph.ts) | The guardrails catch the patterns they name and nothing else, so each new rule needs a new regex. Example: the "no GSAP on a `Light`" check matches variable names with `/^(light\|lights\|[a-z]\w*Light)$/`, so it misses `const l = player.light` and would flag a DOM element named `rimLight`. Meanwhile the gameplay invariant that matters most, cave solvability, has no guardrail (BUG-1). | Code |
| AGENT-6 | **Dead presets escape knip** | [ParticleEffectsConfig.ts:208-274](../../src/config/ParticleEffectsConfig.ts#L208-L274), [SpritesheetConfig.ts:11](../../src/config/SpritesheetConfig.ts#L11) | Preview-only presets (`Explosion`, `BlueFlame`, the `ring` frame) are not flagged and can mislead an agent about which effects the game uses. | Code, not re-checked |
| AGENT-7 | **Stick snap-back logic has no tests** | [InputManager.ts](../../src/input/InputManager.ts) | An agent editing it has no safety net. Extract it as a pure helper (see RISK-1). | Code |

---

## 5. Bugs and risks

### 5.1 Confirmed in code

"Confirmed" here means the mechanism is in the source. None of these has been reproduced on a device in either audit.

| ID | Sev | Where | Bug and repro | Evidence |
|---|---|---|---|---|
| BUG-1 | Med | [LevelBlueprint.ts:200-334](../../src/level/LevelBlueprint.ts#L200-L334) (`createExitGroups`), [MapUtils.ts:207-280](../../src/utils/MapUtils.ts#L207-L280), [PracticeRooms.test.ts:61-66](../../src/level/PracticeRooms.test.ts#L61-L66) | **No switch-reachability check.** Connectivity is enforced before placement, often through one 3-tile tunnel. `setupGatedAreaAroundExit` then seals a 5x5 or 7x7 ring of gate bodies around each exit, which can plug a tunnel wall to wall. The switch is placed by Euclidean distance and "not inside a gated area" only; nothing checks a path from spawn with closed gates blocked. Failure cases: the exit lands on a bridge corridor with spawn on one side and the switch on the other; in multi-exit caves, exit 1 blocks switch 2 while exit 2 blocks switch 1; on the unconstrained fallback (`:271`) the spawn point, already spliced out of the `OpenTilePool`, is not excluded from the gate cage. [PracticeRooms.test.ts](../../src/level/PracticeRooms.test.ts) calls `reachableFrom(map, spawn)` on a map where gate tiles are open, so it cannot catch this. **Probe (1,050 caves, depths 1 to 7, 150 seeds each):** 0 caves with no reachable exit once gates open in order, helped by depths 3 to 6 spawning 2 to 3 exits; 3 caves start with a switch behind a gate (depth 5 x1, depth 7 x2); placement falls back to unconstrained, with a console warning, in 12, 17 and 13 of 150 caves at depths 5, 6 and 7 (about 8 to 11%), dropping the distance rules. **Fix:** a gate-blocked solvability test on fixed seeds across depths 1 to 7 (plan item 1.3), made strict by the non-entrapment rule in section 8.7, which is mandatory once each cave has one exit (L-3). | Probe measured; mechanism re-checked |
| BUG-2 | High | [World.ts:631-635](../../src/core/World.ts#L631-L635), [Player.ts:157-177](../../src/entities/Player.ts#L157-L177), [CameraManager.ts:185-250](../../src/core/CameraManager.ts#L185-L250), [WorldDebugProbe.ts:35-40](../../src/core/WorldDebugProbe.ts#L35-L40) | **The pointer stop-zone is centered on the sprite's corner, not the ball.** `World.updateFromInput` takes the player's screen position from `sprite.x/y`, which is the top-left corner. `handleAttractorMove` stops the ball when the pointer is within `8 px x scale` of that point, while the steering force is computed from the body's true center. The corner is `0.48 m x 16 = 7.68 px` away on each axis, about 10.9 px diagonally, so the stop-zone does not contain the ball's center. **Repro:** hold the mouse or a finger dead-center on the orb; instead of stopping, it keeps being steered and jitters, unless the pointer is over its top-left corner. The same offset shifts camera centering by 7.68 px x scale and skews `?debug` tile coordinates. **Fix (owner, 2026-12-09):** re-anchor all sprites to the center (ARCH-3), which removes the corner offset at its source. | Code, re-checked |
| BUG-3 | High | [InputManager.ts:178-231](../../src/input/InputManager.ts#L178-L231), [Player.ts:120-141](../../src/entities/Player.ts#L120-L141) | **Touch: each tap of a double-tap steers the ball.** Every `touchstart` sets `pointer.isDown` at once. With `instantlyChangeDirection` on, each tap of a double-tap (the LIDAR gesture) yanks the ball's direction toward the finger for the few frames it touches the glass, or zeroes the velocity if the tap lands near the orb. One finger reproduces it: coast, then double-tap away from the ball's path. Two fingers are the pinch zoom by design: a second finger starts the pinch and suspends steering until all fingers lift (O-1, [rendering-and-input.md:41-43](../rendering-and-input.md)). | Code, re-checked |
| BUG-4 | Med-High | [InputManager.ts:124-128](../../src/input/InputManager.ts#L124-L128) | **Right-click sticks steering on.** `onMouseDown` never checks `e.button === 0`, and nothing handles `contextmenu`. **Repro:** right-click the canvas during play. The context menu swallows `mouseup` without a window blur, leaving `pointer.isDown` true and pulling the player toward the cursor until a left-click. | Code, re-checked |
| BUG-5 | Med | [InputManager.ts](../../src/input/InputManager.ts) `pollGamepad` | **Gamepad reconnect reads held buttons as fresh presses.** On disconnect, `prevPadButtons` is reset to `[]`. On reconnect, `justPressed` is `down && !prev[i]`, so any held button fires. `MenuPad` re-arms on reconnect; the gameplay path does not, which diverges from the docs. **Repro:** in play, hold fire (button 0) or pause (9), unplug the pad, plug it back in while held: a spurious LIDAR pulse or pause toggle. **Fix:** move the edge logic into a pure helper and test it. | Code, re-checked; needs a device repro |
| BUG-6 | Med | [MapRevealLayer.ts:30-81](../../src/lidar/MapRevealLayer.ts#L30-L81) | **Map-reveal mask is a coarse polygon, and the flash geometry is retained.** Line 30 draws `circle(0, 0, 1)` at a 1 px radius and scales it up about 2,200x at Depth 6. PIXI 8 picks the segment count from the local radius, so the circle tessellates to roughly 8 sides with visibly flat facets when scaled. Also, after the flash fades to 0, the flash `Graphics` (about 5,850 stroked segments) stays attached, visible and at alpha 0 for the rest of the cave instead of being detached and cleared. | Code; the `circle(0,0,1)` call re-checked, the facet count and retention not |
| BUG-7 | Med | [hud.css:48](../../src/core/hud.css#L48), [intro.css:582-587](../../src/core/intro.css#L582-L587) | **`color-mix()` has no fallback.** WebKit before 16.2 drops the whole declaration. On such a device, collected Sentry HUD pips never fill, the keyboard/gamepad focus ring has no outline, and active Modes switches lose their highlight. There are 15 uses in the CSS. This only bites if the test iPad is still on iPadOS 15 or early 16; a 7th-gen iPad can run later versions. Removing the pips (PLAY-11) removes the pip case; the focus ring and Modes highlight remain. | Code, re-checked |
| BUG-8 | Med | [CollisionDispatcher.ts:53-101](../../src/core/CollisionDispatcher.ts#L53-L101), [GameFlow.ts:117-137](../../src/core/GameFlow.ts#L117-L137) | **Contacts fire gameplay sounds and unlocks during transitions.** Physics keeps stepping through `deathPending`, `covering` and `revealing`. `stalkerTouch` checks `acceptsGameplayEvents()`, but `switchPressed`, `torchPickup`, `playerHitWall` and the SFX and destroy in `sentryPickup` have no phase guard. **Repro:** run out of light while coasting into a switch, torch or wall. Gates unlock noisily, or pickup and bump sounds play through the death silence. **Spec:** `sentryPickup` counts on purpose during `revealing` (`GameFlow.acceptsPickups()`), so guard each handler with its matching check, not one blanket rule. | Code, re-checked in the dispatcher; guards further down the call chain not traced |
| BUG-9 | Med | [World.ts:294](../../src/core/World.ts#L294), [CollisionDispatcher.ts:87-94](../../src/core/CollisionDispatcher.ts#L87-L94), [StalkerBrain.ts:221-250](../../src/ai/StalkerBrain.ts#L221-L250) | **A Stalker in continuous contact cannot sting twice.** `World` hooks only Planck's `begin-contact`. **Repro:** get stung once while pinned with the Stalker in a dead-end pocket so the fixtures never separate. When its retreat timer expires it hunts again and pushes against the player harmlessly, because `begin-contact` does not re-fire without a separation. **Fix:** a continuous-contact re-check in `fixedUpdate`. | Code, the single hook re-checked |
| BUG-10 | Low-Med | [ParticleEffectPreviewer.ts:51](../../src/particleEffectPreviewer/ParticleEffectPreviewer.ts#L51) | **The particle previewer binds a constant delta.** `ticker.add(this.update.bind(this, this.app.ticker.deltaMS))` freezes the boot-time value, so `/particles.html` runs 2 to 2.4x too fast on 120/144 Hz displays. Dev tool only. | Code, re-checked |

### 5.2 Suspected

| ID | Sev | Where | Risk | How to check |
|---|---|---|---|---|
| RISK-1 | Low | [InputManager.ts](../../src/input/InputManager.ts) `pollGamepad` | The stick snap-back check only runs when the magnitude is outside the deadzone, so its history (`stickPrevMag`, `stickLastPollTime`) is not updated inside it. A later sample can be compared against a stale point. The function's own docstring says it "must be called once per poll with the raw (pre-deadzone) stick" ([InputManager.ts:311](../../src/input/InputManager.ts#L311)), yet `pollGamepad` short-circuits it with `mag > dz && ...` (`:302`, re-checked). | Extract `isStickSnapBack` as a pure helper and unit-test a return-through-deadzone sequence. |
| RISK-2 | Med | [LightRenderPipeline.ts:202](../../src/core/LightRenderPipeline.ts#L202) (`renderPlayerViewLights`) | In the Hardcore path, `container.addChild(mask, group, ...)` adds the player-view mask (`playerViewMask`, a fan mesh on `PIXI.Texture.WHITE`) before its group. PIXI 8.9 only skips a mask in normal traversal after its first stencil push sets `includeInBuild` to false, which is why sprite-before-mask ordering works elsewhere. Here the mask may be drawn as a plain white fan for one frame when entering a Hardcore cave. **Raised in priority by L-1:** once Hardcore is the default, this path runs for every player. | Enter a Hardcore cave and step-capture the first frames on the iPad. |
| RISK-3 | Low-Med | [InputManager.ts:102-111](../../src/input/InputManager.ts#L102-L111), `onTouchEnd` | `touchstart` and `touchend` do not call `preventDefault`. When the last finger lifts, the touch guards are already cleared, so a browser's compatibility `mousedown`/`mouseup` lands on the mouse handlers unguarded. Fix: FEEL-4, one `PointerEvent` path with `pointerId` tracking, which deletes half the state machine and also closes BUG-4. | Tap during play with `?debug` and watch for mouse-handler side effects. |
| RISK-4 | Med | [AudioManager.ts:235-261](../../src/audio/AudioManager.ts#L235-L261), `:370-383` | Touching the intro (which sets `gestureSeen` while `musicAllowed` is still false) and then pressing Start on a gamepad calls `enableMusic()` and starts `html5` music inside an animation frame, outside a user activation. WebKit's `HTMLMediaElement` autoplay policy often blocks that, leaving the music silent on iPadOS. | Tap a skin card, then start with the pad, on the iPad. |
| RISK-5 | Low | [sw.ts](../../src/sw.ts) (`skipWaiting`, `clientsClaim`, auto update) | A new service worker can take over a page that is still running old code, which conflicts with the "keeps running until next launch" comment. There are no lazy imports, so the effect is a stale session, not chunk errors. Align the comment, or drop `clientsClaim`, before any dynamic import is introduced. | Deploy twice mid-session and watch what the open tab does. |
| RISK-6 | Low-Med | [Stalker.ts:107-129](../../src/entities/Stalker.ts#L107-L129), [PulseFront.ts:34-39](../../src/lidar/PulseFront.ts#L34-L39) | A pulse is spent on first contact with the Stalker's outer edge, then a zero-width ray is cast to its center. A Stalker half-exposed around a corner takes no damage if its center is just behind the corner. | Unit-test the disc-then-ray decision with a half-occluded target. |
| RISK-7 | Low-Med | [ParticleEffect.ts:253-259](../../src/particles/ParticleEffect.ts#L253-L259) | At 40 to 50 fps or during fast flicks, the emit loop spawns all due particles at the end-of-frame position instead of interpolating from the previous one, producing bright bloom knots and gaps in the trail. | Flick fast on a tablet running near 50 fps. |

---

## 6. Performance: iPad 7th gen (A10, DPR 1)

**No item in this section has a device reading behind it.** Every millisecond figure is an estimate from code. Target: the iPad at 1080x684 runs about 20 ms p50, so about 3 ms buys 60 fps; anything beyond that is budget for visual detail. PERF-1 and PERF-2 are candidate explanations for the two open mysteries in [performance.md](../performance.md) (about 4 ms from the entity layer, `render*` climbing to 7.4 ms with retained glows); they are hypotheses until measured. Each item names the reading that gates it.

**Measurement protocol.** Benchmark each GPU change on the iPad at Depth 6, fresh and again after 20 pulses, reading `?debug`'s frame p50 and p95, `render*`, `unacct**`, the draw count and the share of frames over 25 ms. Under L-1, take the readings with Hardcore on.

| ID | Item | Mechanism | Proposed fix | Est. gain (unmeasured) | Measure first |
|---|---|---|---|---|---|
| PERF-1 | **Particles: no culling, one draw per effect, oversized texture** [ParticleEffect.ts:140-317](../../src/particles/ParticleEffect.ts#L140-L317), [ParticleEffectManager.ts:179-183](../../src/particles/ParticleEffectManager.ts#L179-L183), [sprites.json](../../public/assets/spritesheets/sprites.json) | (a) Each effect owns a `ParticleContainer`, so one unbatched draw and a dynamic buffer upload per active effect. At Depth 6 that is 29 entity containers (20 Sentries, 5 torches, 3 switches, the player; about 540 live particles), all updated and drawn even when about 75% of the cave is off-screen. Nothing culls them (re-checked: no `renderable` or in-view test in `particles/`). (b) [sprites.png](../../public/assets/spritesheets/sprites.png) is 256x448, not power-of-two, and `circle_soft.png` is a 256x256 frame drawn at 2 to 12 px (atlas sizes re-checked); without mipmaps that minification is suspected to thrash the PowerVR texture cache. | **Cull:** set `container.renderable = inView` (never detach, so PIXI's draw list stays cached) and skip `update` for off-screen static emitters; this matters more at the default 1.8 zoom (L-1). **Texture:** pad the atlas to 256x512 with mipmaps, or add a 32x32 soft-circle frame for small particles. **Share:** one `ParticleContainer` for single-texture ambient effects such as dust (each container binds one texture, [performance.md:34](../performance.md), #106); effects with distinct frames keep their own, culled, containers. **Trail:** interpolate emission (RISK-7). | 2.0 to 3.5 ms GPU, about 0.5 ms CPU | Draw count at Depth 6. `isRenderGroup` was already tried, so read [perf-history.md](../perf-history.md) before retrying a container change. |
| PERF-2 | **LIDAR glow strokes** [EdgeGlowSegment.ts:52-75](../../src/lidar/EdgeGlowSegment.ts#L52-L75), [LidarManager.ts:217-230](../../src/lidar/LidarManager.ts#L217-L230) | `EdgeGlowSegment.render` calls `gfx.stroke()` once per 0.16 m chord (re-checked). About 800 per chunk, and about 8,800 retained `BatchableGraphics` entries after 15+ pulses at Depth 6. `GlowChunkPacker` packs by time, not space, so no chunk can be viewport-culled, and any batch rebuild walks thousands of items. In timed mode every active glow is re-stroked each frame (ARCH-2c). | **Option A:** write revealed chords as 2 px quads into one preallocated, append-only `no-batch` `PIXI.Mesh` (or four spatial quadrant meshes); `render*` then stays flat regardless of segment count, and a `birthTime` vertex attribute gives GPU-faded "wall cling" for #118 at no CPU cost. **Option B:** bake sealed chunks to a texture once, for static glows only. Both remove the per-segment batch items; only A also serves #118. | 4.0 to 5.5 ms of `render*` late in a cave; the mesh itself about 0.05 ms at any segment count | Stroke count per frame during a busy pulse in timed mode. If timed mode ships, this is the top cost. |
| PERF-3 | **Lights: sprite plus stencil mask** [Light.ts:90-170](../../src/light/Light.ts#L90-L170), [LightRenderPipeline.ts:274-316](../../src/core/LightRenderPipeline.ts#L274-L316) | Each light is a sprite clipped by a stencil mask that is a `no-batch` fan mesh. PIXI 8.9's stencil path replays the mask's draw instructions on pop, so each light costs three draws: stencil-push fan, the full `2R x 2R` sprite quad, stencil-pop fan. For about 16 on-screen lights that is the 56 draw calls the Lights-off reading in [perf-history.md](../perf-history.md) removed. The sprite quad also wastes fill where walls clip a 10 m torch in a 2 m hall. | Sample the radial gradient directly on the fan mesh (`uv = 0.5 + localPos / (2 x radiusPx)`) with tint and alpha, and delete the sprite and stencil masking for normal lights: one draw per light instead of three, no stencil attachment on the lightmap, and an estimated 3 to 5 times less fill where walls clip a large light. The player-view mask in `renderPlayerViewLights` stays, since the default view is still clipped (L-1). Unlike T12, which was rejected for cutting only CPU, this targets GPU fill and draw calls, and #93 already builds the fan mesh each frame. **Decided (2026-12-09):** build it only if the reading shows the cost. | 1.5 to 2.5 ms GPU, 35 to 40 fewer draws | Count draws at Depth 6 with `?debug` and A/B the Lights toggle. |
| PERF-4 | **`BloomCrtFilter` combine cost** [BloomCrtFilter.ts:69-174](../../src/core/BloomCrtFilter.ts#L69-L174), `:308-323` | The combine fragment runs `precision highp float` and a `sin`-based hash on every pixel, about 738k pixels a frame (shader re-checked). High-argument `highp` `sin` is suspected to be slow on PowerVR. The vignette and curvature math runs even when both are 0, which is 4 of 5 skins. Line 159, `finalColor += vec4(n, n, n, finalColor.a)`, adds the alpha to itself as well as the noise to the colour (line re-checked; an inherited alpha bug). `KawaseBlurFilter` is the only import from `pixi-filters` in the repo (re-checked). | Replace `rand` with a 128x128 single-channel noise texture shifted per frame, with the colour math at `mediump`; skip vignette and curvature when 0; fix the alpha add; inline the 25-line Kawase shader to ping-pong directly between the two bloom targets, which saves a third pooled render target, and drop the `pixi-filters` dependency from [package.json](../../package.json). | 1.0 to 2.0 ms GPU | Take the Bloom off / CRT off reading on the shipped build; do it if CRT off saves about 1 ms or more. [configInvariants.test.ts](../../src/testing/configInvariants.test.ts) pins the CRT noise, so update that guardrail on purpose. |
| PERF-5 | **Lightmap blend, wall overdraw, map-reveal cleanup** [StageLayers.ts:72-76](../../src/core/StageLayers.ts#L72-L76), [CaveWallRenderer.ts:19-39](../../src/level/CaveWallRenderer.ts#L19-L39), [MapRevealLayer.ts:70-74](../../src/lidar/MapRevealLayer.ts#L70-L74) | The lightmap sprite (`lightmapSprite`, `blendMode = 'add'`) is the first child drawn onto `worldContainer`'s freshly cleared target, so additive blending runs forcing blend state across the full frame before the walls paint opaque black over 55 to 70% of the same pixels. `CaveWallRenderer` submits the whole 96 m cave (about 18k triangles) unculled every frame. The map-reveal flash geometry is never cleared (BUG-6). | Normal blend for the first draw; cull or chunk the wall geometry; detach and clear the flash after the wave. | 0.5 to 1.0 ms GPU | Layer toggles in `?debug`. |
| PERF-6 | **Hardcore rebuilds child lists every frame** [LightRenderPipeline.ts:145-146, 176](../../src/core/LightRenderPipeline.ts#L145-L146) | The Hardcore path empties and rebuilds `playerViewGroup`'s child list each frame (`attachedLights.length = 0`, `removeChildren()`; re-checked). That is garbage-collection churn on a low-RAM device, and may cost more than the docs suggest. | Keep the group attached and update only when the light set changes, as normal play already does (`syncAttachedLights`). | Not estimated | Frame-time spikes in Hardcore. **Raised in priority by L-1:** this becomes the default render path. |
| PERF-7 | **`DynamicLight.update` rebuilds its polygon every frame** [Light.ts](../../src/light/Light.ts) | Rebuilt while in view even when position and radius have not changed. | Skip when unchanged. | Not estimated | The Lights toggle. |
| PERF-8 | **Per-frame allocations** [LightManager.ts](../../src/light/LightManager.ts), [Light.ts](../../src/light/Light.ts) | `getAllLights()` allocates an array per frame; `getPosition()` copies on every call and is called several times per light per frame. | Reuse or return views. | Small | Heap timeline on the device. |

**Already tight, so do not chase:** bloom and CRT are one combine shader; Kawase runs at half resolution; `LightFalloffFilter` is clipped to the light's box by `clipToLight`; the lightmap resize is debounced. PERF-4 is the one exception to test, on a reading.

---

## 7. What *Echoes* is

### 7.1 The emotional loop

*Echoes* is tactile sensory cartography: a game about painting memory onto pitch darkness, where dread of the dark is balanced by growing trust in your own senses. One loop, in four beats:

1. **See: hush and blindness.** You drop into a pure black void where your own warmth is a small, slowly burning candle (`LightHealth`); the light shows only what is close.
2. **Hear: the ping.** A pulse turns unseen stone into lasting neon line art. It is a risk as well as a sense: it also alerts Stalkers within 20 m (`StalkerConfig.senses.hearRange`).
3. **Remember: reading negative space.** Chambers, corners and danger are read from thin luminous contours floating in black; the glow is the memory.
4. **Return: release and reflection.** An opened gate, a quiet pause (the aphorism cards, silence on light-out, the same-cave restart), then the descent. A retry is mastery of a known cave.

### 7.2 Signature mechanics

| Mechanic | Description |
|---|---|
| Light is health | Your radius is your life. Stings shrink it, the third puts it out, torches restore it. Failure is a dimmer room, not a death screen. Guttering below 2 m replaces a red screen vignette. |
| LIDAR is memory and weapon | The pulse reveals space and the same pulse hurts Stalkers. Seeing and remembering are one act. It also alerts Stalkers within 20 m. |
| "First colour wins" | `LidarCoverage` keeps the first colour, so a mapped cave is a personal record of where you stood when you found each wall. |
| Same cave, again | A light-out rebuilds the identical seed, so failure teaches the cave and retry becomes mastery. |
| Literary voice | The aphorism cards are the game's written voice and a strong identity lever. |

### 7.3 Aesthetic grammar

Disciplined, in-world restraint:

- Near-black as the default and light as the only colour: true `#000000`, a hard bloom threshold of 0.5, very low noise (0.087) so black stays black.
- Gradient glow instead of flat shapes; bloom and CRT as the tactile surface.
- No HUD clutter: the light is the health.
- Only negative hits shake, and effects that do not read get deleted (guarded in [architecture.test.ts](../../src/testing/architecture.test.ts)).
- Quiet music, and skins as a palette choice.

### 7.4 What is out of tune with that identity

| # | Issue | Detail | Evidence |
|---|---|---|---|
| 1 | **Stalkers and unlit gates are visible in the dark in normal play** | `MaskingSystem` only runs in Hardcore, so in normal play the dark hunter and its 3.6 m crimson halo show across unlit rooms and through rock, which removes the ambush tension ([gameplay-systems.md:82](../gameplay-systems.md)). **Resolved (L-1):** Hardcore is the default, so dark entities are hidden outside the light; unmasked play stays as a Modes entry (decided 2026-12-09). | Code, re-checked |
| 2 | **The LIDAR rainbow clashes with skins and entity colours** | `LidarConfig.colorGradient` (orange, lime, mint, blue) paints caves in the hues reserved for torch gold, exit green/aqua and switch/gate blue. That breaks the ΔE ≥ 30 colour-coding rule enforced on skins ([configInvariants.test.ts:174-224](../../src/testing/configInvariants.test.ts#L174-L224)) and clashes with palettes like Ghost and Retro Neon. | Code, not re-checked |
| 3 | **Square gate cages in rounded caves** | `createExitGroups` stamps rigid hollow squares of 1x1 gate boxes that clip into the rounded `CaveContourUtils` walls; the same ring is the mechanism behind BUG-1. **Resolved (L-3):** organic gate shapes around one exit sanctuary (section 8.7). | Judgment |
| 4 | **One difficulty curve for two audiences** | Depth 2+ adds Stalker predation and a 140 s burn clock at once, so one curve served an 8-year-old on an iPad and an adult on a controller. **Resolved (L-1):** Wander Mode is the pressure-free option (PLAY-1). | Judgment |
| 5 | **Light-out card tone for ages 8 to 13** | The light-out card draws from [negative-aphorisms.txt](../../public/text/negative-aphorisms.txt), which may be too bleak for younger players. **Decided (2026-12-09):** Wander Mode draws from a separate, gentler set; default play keeps the current lines. | Judgment |
| 6 | **Positive feedback may be thin** | Only negative hits shake, by design, so torches, exits and Sentry rewards have to earn their weight through light, particles and sound. Sentry pickups have no juice on purpose: it was invisible in playtesting ([gameplay-systems.md:117](../gameplay-systems.md)). JUICE-12 is the proposal built around that result. | Code (Sentries); judgment (the rest) |
| 7 | **Gate puzzles are shallow** | Gate-locked switches appear in only 3 of 1,050 caves, so most puzzles chain trivially, and 2 to 3 identical exits at depths 3 to 6 let a player leave after one switch with most of the cave untouched. **Resolved (L-3):** one exit behind K switches (section 8.7). | Probe measured |
| 8 | **Hardcore's zoom** | Every Hardcore cave starts at zoom 1.8, which becomes every player's default under L-1. It adds tension but may frustrate younger players. **Decided (2026-12-09):** Wander Mode starts at the normal zoom (`defaultZoom` 1). | Judgment |
| 9 | **Skins and music are under-used as identity** | They are aesthetic levers that do not touch gameplay. | Judgment |

### 7.5 How the mechanics interact today

| Pairing | What happens | Verdict |
|---|---|---|
| **Light x LIDAR** | Light reveals now; LIDAR remembers. | The best pairing in the game. Under-explained to new players. |
| **LIDAR x Stalker (x Hardcore)** | A pulse reveals terrain, alerts Stalkers within 20 m, stuns and damages those in line of sight, and on a kill paints a 6 m crimson map (the whole cave in Hardcore). You then run by memory of the glow. | The signature panic moment: every pulse is a risk-and-reward decision. |
| **Hardcore x reveal-on-clear** | Killing a cave's last Stalker reveals it whole. | Probably the best moment in the game, hidden behind a mode. L-1 makes it the default experience. |
| **Sting x knockback x shrink** | One hit shrinks your light and pushes you away. | Strong, if it reads clearly on a tablet. |
| **Light-as-health x low light x torches** | Healing sits in unlit space, so you go into the dark for it: a good tension trade. Guttering below 2 m creates dread. But picking up a torch destroys its 10 m static light to add 2 m to yours ([CollisionDispatcher.ts:79-86](../../src/core/CollisionDispatcher.ts#L79-L86)). | A bittersweet paradox: healing plunges a lit chamber into darkness and erases a landmark. The ember in JUICE-8 answers it. |
| **Momentum x walls x input** | With `instantlyChangeDirection` on, any stick tilt overwrites the velocity direction (`Player.applyDirectionalForce`), so momentum shows only after letting go. | Settled by O-3: touch keeps the snap; gamepad and mouse get selectable schemes (FEEL-5). |
| **Switches x gates x exits** | Puzzles over space, but shallow. Multiple exits all lead to the same next depth. | Shallow, and multi-exit dilutes exploration. Replaced by L-3 (section 8.7). |
| **Sentries x trail x map reveal** | Harmless collectibles that, today, fill HUD pips and silently lengthen the trail ([Player.ts:342-348](../../src/entities/Player.ts#L342-L348)) with no gameplay payoff. Their best emergent behaviour, Sentry Echoes (`EdgeRevealLayer`, wandering passive sonar buoys), is off by default. | Under-leveraged. O-4 requires every Sentry for the reveal and removes the pips (PLAY-10, PLAY-11); PLAY-2 turns Sentry Echoes on. |
| **Skins** | Cosmetic only. | Under-leveraged for kids' self-expression. |

**Richest emergent moments:** a pulse that wakes a Stalker in a lit corridor; the torch-versus-dark decision; a second run through the same seed where you already know the way.

**Under-leveraged:** memorising a cave is never named or rewarded. A visual hint that a cave is "known" would make the loop legible.

---

## 8. Juice, expansion and plan

### 8.1 Ground rules for visual work

- **No new full-screen passes.** Add to what already runs: a uniform inside the existing combine pass is nearly free; a new pass is not.
- **Budget:** once the performance items free about 5 ms (estimate), reinvest under 0.6 ms of it.
- **Dark stays dark.** Keep backgrounds pure near-black and do not lift shadows. No textured floors or grey fog-of-war.
- **Avoid:** extra blur passes, per-frame `RenderTexture` allocation, per-particle shaders, and large blend-mode sprites (fill rate). Chromatic aberration only inside the pulse wavefront band (JUICE-1) and as the edge-only sting prototype (JUICE-5).

### 8.2 Juice catalogue

| ID | Item | Detail | Est. cost |
|---|---|---|---|
| JUICE-1 | **Pulse wavefront ripple** | One `uniform vec4 uWavefront` (centre UV, radius, strength) in `BloomCrtFilter`'s combine shader, behind a `?debug` toggle. Inside a thin 16 px band behind the expanding pulse (or a Stalker kill wave), warp the sample coordinate radially by 1.5 to 2 px and split R/B by ±1 px, so the pulse ripples the lightmap and particles like sound through dark water. A/B frame time on the iPad before keeping it. The signature "hear it" moment. | Under 0.15 ms (est.), in a pass that already runs |
| JUICE-2 | **Light-out desaturate and crush** | A uniform tweened over about 0.4 s, no new pass. Makes failure feel deliberate, not punitive. | Low |
| JUICE-3 | **Iris transition** | A light-radius iris on cave change, through `TransitionDirector`. | Low |
| JUICE-4 | **Stalker presence in the noise** | CRT noise intensity rises with Stalker proximity, through an existing uniform. | None |
| JUICE-5 | **Sting / gutter chromatic split** | A one-float `uAberration` uniform during the 0.3 s sting stutter and low-light dips: ±1.5 px radial R/B separation near the screen edges, "optical unease" with no HUD. **Decided (2026-12-09):** prototype behind a `?debug` toggle and judge by eye on the iPad. | No extra pass |
| JUICE-6 | **Luminance-weighted blue-noise grain** | The noise-texture swap from PERF-4, scaled by `smoothstep(0.02, 0.35, luma)` so pure black rock gets no static at all while lit gradients get warm analog grain. Estimated as a saving of about 0.5 to 1 ms, not a cost. Touches the CRT-noise guardrail. | Negative (est.) |
| JUICE-7 | **Skin-paired sonar palettes (#118)** | Pair each `SkinPreset` in [SkinsConfig.ts](../../src/config/SkinsConfig.ts) with its own three-stop tonal sonar gradient (near, mid, far), ΔE-checked against entity colours, keeping crimson for Stalkers. Examples: Cool Cyan (white-ice, cyan, deep indigo), Ember (pale amber, copper, warm slate), Ghost (silver, mist blue, charcoal-violet). Fixes out-of-tune item 2. Needs the `SonarStyle` threading from ARCH-2b. Add a **live preview**: selecting a skin card on the intro emits one soft pulse through the background cave in that skin's palette. | Low |
| JUICE-8 | **Torches** | Two ideas. **Organic flicker:** per-torch noise on flicker and radius, tuned with GSAP on `light.tweenables` inside [Light.ts](../../src/light/Light.ts) (`tweenables` is `protected`, and [architecture.test.ts:156-183](../../src/testing/architecture.test.ts#L156-L183) forbids GSAP on a `Light` outside [Light.ts](../../src/light/Light.ts)). **Kindled afterglow:** on pickup, instead of deleting the torch's light, settle its already-computed `StaticLight` to a 2.2 m, 0.18-alpha warm ember, so collected torches stay as quiet "I've been here" breadcrumbs at no extra raycasts. The ember answers the torch paradox in section 7.5. | None to low |
| JUICE-9 | **Dust in the light** | About 30 to 40 slow motes in one shared `ParticleContainer` (one draw), placed in the light-masked layer so they show only inside illuminated space, wrapped modulo the viewport, drifting with the orb's velocity and the pulse wave. Cost stays confined to the visible area. | Low (about 0.3 ms with JUICE-11 and JUICE-12, est.) |
| JUICE-10 | **Contour drips** | After a pulse, a brief glint at contour corners, reusing the timed glow path. (Mind ARCH-2c: the timed path is the slow one.) | Low |
| JUICE-11 | **Velocity squash and wall-skim sparks** | Center-anchor the player sprite and apply a restrained ±5% velocity stretch, plus a 4-mote tangential spark on `playBump` impacts. Depends on ARCH-3, which is now plan item 1.2. | Low |
| JUICE-12 | **Sentry pickup implosion** | Pull 5 purple motes inward from 1.8 m into the orb over 0.22 s, and step a rising pentatonic interval per collected Sentry, leading into the map-reveal chime chord. Designed around the playtest result that outward bursts were washed out by the player's core. Once the pips are gone (PLAY-11), the rising pitch is the only progress cue toward the reveal. **Decided (owner, 2026-12-09):** the rising pitch is the progress cue, so it ships with the pip removal (plan item 1.9); the inward motes stay in 3.5. | Low |
| JUICE-13 | **Depth-band tint** | Shift the light tint per depth band through the existing `tint` tweenable inside [Light.ts](../../src/light/Light.ts). On the player light, any shifted tint must keep at least one full `0xff` channel (`HardcoreMask.lightmapPeak` normalises by it in default play under L-1; [configInvariants.test.ts:195-204](../../src/testing/configInvariants.test.ts#L195-L204)). Mood shifts with no new pass. | None |
| JUICE-14 | **"Creatures in the torchlight"** | Not scheduled. An idea for the unmasked Modes entry only: apply `LightFalloffFilter` to dark, non-emissive entities (Stalker, unlit gates), so a Stalker stays invisible until its silhouette crosses a torch's pool or a Sentry's glow. Default play already hides them (L-1), and the unmasked entry is kept as today's normal play (decided 2026-12-09). | Low |
| JUICE-15 | **Diegetic health notches** | **Locked (L-2):** prototype three subtle perimeter notches or arcs on the light's own ring, one per remaining sting of the 3-sting budget (`LightHealth`), behind a config or debug toggle, and judge tablet readability alongside the radius shrink and low-light guttering. | None |
| JUICE-16 | **Luminous menu cursor** | The intro's virtual cursor becomes a small luminous point with an eased GSAP move and a soft tick. | None |
| JUICE-17 | **Haptics** | Gamepad vibration on pulse, sting and torch, through the Gamepad `vibrationActuator` where the browser exposes it. iPad Safari probably does not, so this serves controller play on desktop; verify before relying on it. | None |

### 8.3 Input feel

Touch is one finger only (O-1). FEEL-2 is retired: it was a second-finger LIDAR tap, rejected under O-1, and its ID is not reused.

| ID | Item | Detail |
|---|---|---|
| FEEL-1 | **Tap-versus-drag threshold** | A 60 ms / 8 px threshold so quick taps never start attractor steering, and double-tapping to ping never jerks a coasting ball. (Today a tap is judged only at release: `tapMaxDistancePx` 15, `doubleTapMaxIntervalMs` 300.) Fixes BUG-3. One finger. |
| FEEL-3 | **Turn-rate steering** | Replace the instant velocity snap with high-turn-rate angular steering (about 14 to 18 rad/s, plus a brief 120 ms wall-bounce blend): responsive from standstill, yet stick arcs feel weighty and ricochets carry. Parked (decided 2026-12-09); if wanted later it is a third scheme under FEEL-5. |
| FEEL-4 | **Pointer event unification** | One `PointerEvent` path with `button === 0` and `pointerId` tracking. Closes BUG-4 and RISK-3. |
| FEEL-5 | **Selectable control schemes for gamepad and mouse** | Two schemes, offered as an option so they can be compared by playing; players may keep a preference. Touch is not offered the thrust scheme. **Existing:** the stick or WASD pushes the ball that way and the velocity snaps to it; the mouse pulls toward the cursor while held. **Thrust:** the stick sets orientation only and A applies impulse or force along it, so momentum carries and has to be managed. The orb has no facing, so thrust needs a direction: with the stick inside the existing radial deadzone, A applies no force and the ball coasts. **LIDAR bindings:** existing scheme A, Y and RB; thrust scheme Y and RB (Y is button 3 in the standard mapping); Space on the keyboard in both. Today `ActionBindings.fireLidar` is buttons 0 and 5 plus Space ([ActionMapping.ts:44](../../src/input/ActionMapping.ts#L44)). **Card skip:** A still skips cards under thrust, so the thrust action joins the skip rule beside LIDAR and pause; Y, RB and Start keep skipping. Menus use `MenuPad` and are unaffected. **Build notes:** the instant direction change is one global flag, `Config.Movement.instantlyChangeDirection`, read twice in `Player` (lines 172 and 288); it becomes per scheme and per device. The mouse scheme is settled with the FEEL-7 toggles. Follow the CLAUDE.md "Add a player ability" recipe (pass the resolved per-scheme/per-device setting into `Player` via `SpawnEnv` or `PlayerActions` — no new manager or settings import in `Player`, where only `SkinManager` is imported), and persist the scheme choice in its own `SafeStorage` key rather than `ModeSettingsData` ([configInvariants.test.ts:56-61](../../src/testing/configInvariants.test.ts#L56-L61) requires every `ModeSettingsData` boolean to map 1:1 to a `Config.Intro.modes.rows` entry). |
| FEEL-6 | **Touch release inertia (playtest)** | Touch keeps `instantlyChangeDirection`. Playtest whether lifting the finger should leave the ball with its momentum. Today a release away from the ball lets it coast, and a release within `pointerReleaseStopDistance` of it stops it dead (`Player.handlePointerRelease`). |
| FEEL-7 | **Mouse tuning toggles (enhancement, to do)** | A way to switch hold-to-steer and the direction snap on and off for the mouse while playing, to get a feel for how mouse steering should be tuned before its scheme is fixed. The natural home is the `?debug` overlay, which is the project's existing place for A/B buttons (it reads `DebugFlags`, and its defaults are frozen by [configInvariants.test.ts:24-31](../../src/testing/configInvariants.test.ts#L24-L31), which requires every `DebugConfig` flag except `showMapReveal` to default to `false` — phrase overrides for on-by-default behaviours as opt-in flags defaulting to `false` so normal play is unchanged). The snap is one global flag today (`Config.Movement.instantlyChangeDirection`, read at [Player.ts:172](../../src/entities/Player.ts#L172) and `:288`), so this needs a mouse-only override. **Hold-to-steer off (owner, 2026-12-09):** the ball always follows the cursor, with no button held. |

### 8.4 Gameplay expansion

| ID | Idea | Detail | Effort |
|---|---|---|---|
| PLAY-1 | **Wander Mode ("Free Play")** | **Locked (L-1); details decided 2026-12-09:** a Modes entry (`ModeSettingsData` boolean plus one `Config.Intro.modes` row) with no Stalkers, `lightFade: 0`, the normal start zoom (`defaultZoom` 1, not 1.8) and its own gentler light-out card set. In `ModesDrawer` it sits beside the unmasked mode and Sentry Echoes while Hardcore becomes default play ([configInvariants.test.ts:60](../../src/testing/configInvariants.test.ts#L60)'s `'hardcore'`-first row assertion updates in 1.10). | S to M |
| PLAY-2 | **Sentry Echoes on by default** | Turn the existing modifier on by default or fold it into core play, so distant purple sonar flashes make the cave feel alive. | S |
| PLAY-3 | **Seed sharing** | `?seed=` already exists. A "cave of the day" shared within the family is a ritual; the zero-cost version is a copy-seed button. | S |
| PLAY-4 | **One exit sanctuary, K switches (L-3)** | **Locked:** one organic exit sanctuary locked by K nested gates, each with its own switch (K = 1 at depths 1 to 2, 2 at depths 3 to 4, 3 at depth 5 and deeper), and no switch is ever inside or behind any gate. Full spec in section 8.7, including the alcove-throat variant for natural choke points. | M to L |
| PLAY-5 | **Hush** | Stalkers hear pulses. A creep modifier, or a rule that quiet play reduces what they hear, makes restraint a skill. The rule works both ways: slow, quiet movement shrinks what Stalkers hear, while fast wall impacts and frequent pings carry further. Prototype as a Modes entry; write a spec first. | M |
| PLAY-6 | **Echo Flare (trail power)** | One button (B / LB / Shift; on touch, any trigger must be strictly one-finger under O-1 — never a second-finger tap while holding to steer, and a single-finger orb tap while coasting would have to avoid `Player.handlePointerRelease`'s stop-zone) ignites the Sentry-lengthened trail backward like a fuse, lighting the path behind for 1.5 s and stunning any Stalker touching it, at the cost of the stored trail length (back to 0.5 s). Links Sentry collection, pathing and Stalker counterplay into one loop. Needs `TrailHistory` (ARCH-2a). No tracking issue (#90 was deleted). | M |
| PLAY-7 | **Acoustic and luminous surfaces** | **Moss / velvet stone (wall):** swallows LIDAR rays, leaving dark gaps in the contour map, and silences wall bumps. **Singing crystal (wall):** high bounce; when struck by the orb or a pulse it rings an 8 m secondary echo that maps nearby rock and lures Stalkers to the crystal, a natural decoy. **Mirror water (floor):** low-damping glide and +25% reflected light radius, but fast crossings send rings and ripples that Stalkers hear. Needs tile material IDs carried through contours (ARCH-1) and decoupled `PlayerHealth` for the water radius modifier (ARCH-7). No tracking issue (#89 was deleted). | L |
| PLAY-8 | **Name and reward memory** | A visual hint that a cave is "known". One concrete form: on a same-seed retry, a faint ember trace at the spot where the light last went out. | Not sized |
| PLAY-9 | **Nothing customizable is gated (rule, O-2)** | Skins and any other customization are chosen freely and never earned. This matches the code today: `SkinManager` and [SkinsConfig.ts](../../src/config/SkinsConfig.ts) have no lock logic. It also binds future work: skin-paired sonar (JUICE-7) and any new cosmetic ship unlocked. | S |
| PLAY-10 | **All Sentries for the map reveal** | **Decided (O-4; counts 2026-12-09):** the reveal fires only when every Sentry in the cave is caught, and spawn counts come down so that stays reachable. Today the target is a fraction: 3 of 7 at Depth 1, 4 of 12 at Depth 3, 7 of 20 at full size (`sentryTarget` in [ProcGenLevelsConfig.ts:104-109](../../src/config/ProcGenLevelsConfig.ts#L104-L109); practice room 3 uses 3). The field is already clamped to the number spawned, so the change is to make the target the spawned count and lower `sentries` per keyframe, tuned in playtesting. Fewer Sentries also eases the light budget (`DepthScalingConfig.maxTotalLights`; Sentries are dynamic lights). Trail growth per pickup (`Player.onPickup`) then runs to the full count. | S |
| PLAY-11 | **Remove the Sentry pips** | Delete the pip row from `HudOverlay` (the pips element, its fill tween and completion pulse) and its [hud.css](../../src/core/hud.css) rules. In line with the zero-HUD identity both audits describe, and it removes the pip half of BUG-7. With every Sentry required and no counter, progress is read only from the world: the lengthening trail, and the rising pitch per pickup if JUICE-12 is built. | S |
| PLAY-12 | **Depth on the pause screen only** | Remove the `DEPTH N` label from the in-game HUD (`HudOverlay`'s depth label, removed in #136) and show the depth on the pause screen, which is the title overlay opened by `Game.openTitle()`. The HUD is then only the Mute and Title buttons. The same label shows `PRACTICE n / 3` in practice rooms; it goes too (owner, 2026-12-09), and practice progress shows on the pause screen like the depth. Check whether the label appears in the OG screenshot and regenerate it if so. | S |

PLAY-5 and PLAY-7 both make sound a system (what Stalkers hear). If both are built, design them together.

### 8.5 Directions to avoid

| Avoid | Why |
|---|---|
| **Two-thumb touch controls** | Owner red line (O-1). Touch play is one finger. Report any such proposal to the owner at once. |
| **Gating anything customizable behind gameplay** | Owner rule (O-2). Skins, sonar looks and any other customization are always free to choose. It extends to modes: no gating of skins or modes. |
| Weapons, offensive shooting, or LIDAR as damage spam | It cheapens hush and the Stalker dread; the game is about evasion, acoustics and sight. |
| Enemy-variety bloat | Five arcade monster types turn suspense into twin-stick noise. |
| Stat upgrades, currencies, shops, skill trees | Never gate movement speed, LIDAR cooldown or health behind grind; keep rewards experiential only (never cosmetic or customizable, O-2). |
| Lives and game-over screens | Same-seed retry is the identity. |
| Score, leaderboards, or timers in default play | A timer is only ever an opt-in modifier; no mode has one today. |
| Open world, minimap, compass | It kills the memory loop. |
| HUD meters, bars, numbers and icons | Keep every cue in the world: light radius, guttering, sound, contour colour. |
| Textured floors or grey fog-of-war | Any continuous floor texture ruins the pure black contrast that bloom and thin LIDAR strokes depend on. |
| More dialogue or exposition | The aphorisms are the voice. |
| Jump-scare gore | Stalkers should be presence, not spectacle. |

### 8.6 Unified plan

Effort: S / M / L. iPad GPU risk: None / Low / Med. "Gain" means the item should free GPU time (unmeasured estimates).

**Phase 0: read and measure (one device session, no code).** The performance ordering depends on readings no one has taken. Take them with Hardcore on, since it becomes the default (L-1).

| Reading | Decides |
|---|---|
| Bloom off / CRT off on the shipped build | Whether PERF-4 is worth doing |
| Lights toggle and draw count at Depth 6 | Whether to build PERF-3 (only if this shows the cost) |
| Entity layer and particle draw count at Depth 6 | PERF-1 |
| Stroke count and `render*` after 15+ pulses | PERF-2 |
| Hardcore: frame-time spikes; first frames on entering a cave | PERF-6, RISK-2 |
| The Sentry map reveal live on the iPad (listed as a missing reading in [performance.md](../performance.md); scheduled by the Gemini merge) | BUG-6, PERF-5 |
| Hold a finger dead-center on the orb; right-click on desktop; tap with `?debug` open; reconnect a pad with a button held | BUG-2, BUG-4, RISK-3, BUG-5 |
| Read the light-out ([negative-aphorisms.txt](../../public/text/negative-aphorisms.txt)) and exit ([positive-aphorisms.txt](../../public/text/positive-aphorisms.txt)) cards once for tone | Out-of-tune item 5, before any text work |
| Touch: lift the finger while moving, both far from and near the ball | FEEL-6: whether a release should keep inertia (O-3) |

**Phase 1: trust in controls and caves.**

| Item | What | Why it matters | Effort | GPU risk |
|---|---|---|---|---|
| 1.1 | ~~Gamepad edge logic as a pure helper with tests; fix the reconnect edge (BUG-5); snap-back filter as a pure helper with a return-through-deadzone test (RISK-1, AGENT-7)~~ Done 2026-12-09 (#134, PR #162). | Spurious pulses or pauses break trust in the controls, and the helpers make `InputManager` safe for agents to edit. | S | None |
| 1.2 | Center-anchor all entity sprites (ARCH-3, owner 2026-12-09) and update the CLAUDE.md coordinates gotcha in the same change; this fixes the pointer stop-zone and camera offset (BUG-2). ~~Mouse button check (BUG-4)~~ done 2026-12-09 (#134, PR #162). | Felt within seconds of booting on touch and mouse, and unblocks JUICE-11. | M | None |
| 1.3 | ~~Cave solvability guardrail: fixed seeds, depths 1 to 7, gates as walls; fix [PracticeRooms.test.ts](../../src/level/PracticeRooms.test.ts) to block gate tiles (BUG-1)~~ Done 2026-12-09 (#135): guardrail in PR #163; PR #167 re-rolls exits and switches when gates make a cave unsolvable. | Protects puzzles from future generator changes, and is the first step of the sanctuary redesign (1.11). In both audits' top three. | S | None |
| 1.4 | Touch, one finger only (O-1): a tap-versus-drag threshold so double-tap LIDAR never steers the ball (BUG-3, FEEL-1); `preventDefault` or pointer event unification (RISK-3, FEEL-4) | One-finger iPad play for your daughters without taps jerking the ball. | M | None |
| 1.5 | Edge-case sweep: map-reveal mask and flash cleanup (BUG-6), `color-mix` fallbacks (BUG-7), ~~transition phase guards in `CollisionDispatcher` (BUG-8), continuous-contact sting re-check (BUG-9)~~ (done, #138), previewer delta (BUG-10), ~~gamepad-start music (RISK-4)~~ (done, #158, PR #172), ~~the half-exposed Stalker pulse test (RISK-6)~~ (done, #138), the service worker comment (RISK-5) | Closes the remaining code-confirmed bugs and the small suspected ones. | S to M | None |
| 1.6 | Hardcore render path: stop the per-frame child rebuild (PERF-6) and fix the mask order (RISK-2). Do it with 1.10, since that path becomes the default. | Fewer GC hitches on a low-RAM iPad, on what will be every player's path. | M | Low (the fix reduces churn) |
| 1.7 | ~~Decide on forked RNG sub-streams (AGENT-1)~~ Decided (owner, 2026-12-09): fork in the same change as 1.11, so every cave is regenerated once. | n/a | n/a | n/a |
| 1.8 | Control-scheme option for gamepad and mouse: existing and thrust (FEEL-5); playtest touch release inertia (FEEL-6); mouse tuning toggles for hold-to-steer and direction snap, built first since they inform the mouse scheme (FEEL-7). Y fires LIDAR in both schemes. Physics-contact tests (AGENT-3): not now; pure extraction instead. | Settles steering feel by playing both, and lets players keep a preference. | M | None |
| 1.9 | Sentries and HUD: every Sentry for the reveal with lower spawn counts tuned by play (PLAY-10), remove the pips (PLAY-11) and add the rising pitch per pickup as the progress cue (the sound half of JUICE-12), depth and practice labels on the pause screen only (PLAY-12) | A cleaner screen, and the reveal becomes something earned without becoming a chore. | S to M | None |
| 1.10 | **Hardcore as the default experience, plus Wander Mode (L-1).** Promote today's Hardcore behaviour (entity masking, 1.8 start zoom, 1.3 clear zoom, full-cave reveal on the last Stalker) to default play; add Wander Mode (no Stalkers, `lightFade: 0`, start zoom 1, its own gentler light-out card set) to the Modes drawer; keep today's unmasked play as a Modes entry; Sentry Echoes on by default (PLAY-2) | The dark-cartography experience and the full-cave reveal reach every player, and younger players get a pressure-free mode. | S to M | None |
| 1.11 | **One exit sanctuary with K switches (L-3, section 8.7).** Distance-transform placement, K organic gate rings, the non-entrapment check, sibling motes, the distant ring ping and the K-step cadence, with the RNG fork (AGENT-1) in the same change. Starts from the guardrail in 1.3. | Replaces square cages and early exits with real exploration, and saves 2 static lights at depth. | M to L | None (saves 2 lights) |

**Phase 2: iPad headroom.** Do each item only if its Phase 0 reading supports it.

| Item | What | Effort | GPU risk |
|---|---|---|---|
| 2.1 | Particles: cull off-screen containers, share containers per layer, mipmapped or smaller soft-circle frame, interpolated trail emission (PERF-1, RISK-7) | S | Gain (est. 2.5 ms) |
| 2.2 | LIDAR: one retained mesh, or baked chunks (PERF-2) | M | Gain (est. up to 5 ms late in a cave) |
| 2.3 | Lights on the fan mesh (PERF-3), only if the reading reopens T12 (owner, 2026-12-09) | M | Gain (est. 2 ms) |
| 2.4 | `BloomCrtFilter`: noise texture, skip zeroed terms, alpha fix, inline Kawase, drop `pixi-filters` (PERF-4, JUICE-6) | S to M | Gain (est. 1.5 ms) |
| 2.5 | Lightmap blend mode, wall culling (PERF-5); skip unchanged light polygons (PERF-7); allocation trims (PERF-8) | S | Small gain |

**Phase 3: signature juice and identity.**

| Item | What | Why it matters | Effort | GPU risk |
|---|---|---|---|---|
| 3.1 | Wavefront ripple behind a `?debug` toggle, then A/B on the iPad (JUICE-1) | The signature "hear it" moment, in both audits. | M | Low |
| 3.2 | Light-out desaturate and crush, plus the iris transition (JUICE-2, JUICE-3) | Failure feels deliberate, not punitive. | M | Low |
| 3.3 | Skin-paired sonar with intro preview (JUICE-7); needs `SonarStyle` threading (ARCH-2b) | Solves the rainbow clash; gives skins identity. | M | Low |
| 3.4 | ~~Normal-mode masking of dark entities (JUICE-14)~~ Superseded by 1.10: Hardcore masking becomes the default (L-1). | n/a | n/a | n/a |
| 3.5 | Tactile micro-life: dust (JUICE-9), torch flicker and ember (JUICE-8), Sentry implosion (JUICE-12; its pitch ships in 1.9), velocity stretch and sparks (JUICE-11), contour drips (JUICE-10) | Caves feel alive without visual noise. | M | Low (est. 0.3 ms) |
| 3.6 | Small zero-cost touches: depth-band tint (JUICE-13), luminous cursor (JUICE-16), haptics where supported (JUICE-17), Stalker noise presence (JUICE-4) | Mood and controller satisfaction for almost nothing. | S each | None |
| 3.7 | Health notch prototype behind a toggle (JUICE-15; locked, L-2). Also the sting chromatic split (JUICE-5) behind a `?debug` toggle, judged by eye (owner, 2026-12-09). | Tests tablet readability of health without a HUD bar. | S | None to Low |

**Phase 4: gameplay expansion.**

| Item | What | Effort | GPU risk |
|---|---|---|---|
| 4.1 | Clean agent seams first: `PlayerHealth` (ARCH-7), pure `TrailHistory` (ARCH-2a), entity registration consolidation (AGENT-2), finish `LevelContext.services` and add its guardrail (ARCH-5), split `SaveProgress` from `SkinManager` (ARCH-6), remove or label the preview-only presets (AGENT-6), `CaveSession` extraction (ARCH-8) | M | None |
| 4.2 | Seed copy and sharing (PLAY-3); skins stay free (PLAY-9). Sentry Echoes on by default (PLAY-2) moved to 1.10 with L-1. | S | None |
| 4.3 | ~~Gate chains, choke-point seals and Rift exits~~ Replaced by the sanctuary redesign in 1.11 (L-3). | n/a | n/a |
| 4.4 | Hush as a Modes prototype, spec first (PLAY-5) | M | None |
| 4.5 | Echo Flare (PLAY-6) | M | Low |
| 4.6 | Acoustic surfaces (PLAY-7), after ARCH-1 and ARCH-7 (4.1) | L | Low |
| 4.7 | Memory made visible (PLAY-8) | Not sized | Unknown |

**Park for later.**

- New Stalker AI variants.
- More aphorism text beyond the gentler Wander set.
- Any co-op or multiplayer.
- Further difficulty modifiers beyond default (Hardcore) play, until default and Wander Mode tone are confirmed with your daughters.
- Any new full-screen pass.
- Final audio and art (#96, #97): the custom Stalker sprite, `stalkerHit` / `stalkerDeath` / `lightOut` sounds. Needed before a commercial 1.0, independent of architecture.
- Store licensing audit of assets (#119, `ASSETS.md`).

**Recommended order.**

1. **Control fixes with tests (items 1.1 and 1.2).** The reconnect-edge and snap-back helpers (1.1), then the center-anchor change with BUG-2 and BUG-4 (1.2, medium since the 2026-12-09 decision). None change how the game is meant to feel. The one-finger tap threshold (1.4) and the control-scheme option (1.8) follow, because they change feel and need playtesting, not just a test. The Sentry and HUD changes (1.9) are small and can go alongside.
2. **Hardcore as the default plus Wander Mode, with the Hardcore render-path fixes (items 1.10 and 1.6).** A locked decision, small to medium, and it changes what every later reading and playtest measures, so it goes before the device session.
3. **Cave solvability guardrail (item 1.3), as the first step of the sanctuary redesign (item 1.11).** It was in every earlier ordering.

After those: the Phase 0 device session with Hardcore on, then the wavefront ripple prototype (item 3.1). The session costs no code and decides which Phase 2 items are real. The ripple is cheap in every estimate and the best-agreed piece of juice.

### 8.7 Gate redesign: one exit sanctuary, K switches (L-3)

Locked (L-3). This is the spec for plan item 1.11.

**Why one exit and K switches**

- **Exploration depth.** At Depth 6 today (`numExits: 3`), three exits with one switch each make a 96x96 cave easier to leave after exploring one corner. One sanctuary guarded by K switches (K = 1 at depths 1 to 2, K = 2 at depths 3 to 4, K = 3 at depth 5 and deeper) turns every deep cave into an expedition across several wings.
- **Light budget.** One exit plus three switches is 4 static lights, down from 6 for three exits plus three switches. That frees 2 lights under `maxTotalLights` (40) while increasing exploration.

**A. Organic gate shapes**

Today `createExitGroups` stamps a hollow axis-aligned square (`max(|dx|, |dy|) === r`, 5x5 or 7x7) of 1x1 m gate boxes, which makes pixel staircases that clip into the smooth cave walls. The recommended replacement is distance-transform placement with wobbled concentric shells:

1. **Pick a natural cavern with a 2D distance transform** (estimated under 0.2 ms). Compute the distance-to-wall field over the open tiles once, and take the exit position from local maxima with at least 4 m of clearance, far from the spawn. The document says this removes the 8 to 11% random-retry placement failures the probe found.
2. **Polar-perturbed rings, clipped to the rock ("cave-hugging shells").** Define K nested curves around the exit with a smooth seeded harmonic: `r_k(θ) = baseRadius_k + 0.22 * sin(3θ + φ_1) + 0.14 * sin(5θ + φ_2)`. Use compact spacing, for example base radii of 1.5, 2.2 and 2.9 m, so that even K = 3 fits in a natural chamber about 6 m across instead of a 9x9 m tile square.
3. **Let the cave walls be part of the seal.** Where a ring meets or passes behind solid rock, clip it into the wall instead of drawing gate segments inside stone. Each shell then reads as a curved membrane spanning only the open approaches to the exit.
4. **Smooth chords and chain physics, no 1x1 boxes.** Build each ring's body as a smooth closed or wall-anchored Planck chain, traced as chords the same way the cave contours are. Render each as a softly breathing, rounded luminous stroke with subtle nodes, dissolving into `GateDissolve` particles along its arc when unlocked.

Variant, **alcove throat archways:** when the distance transform finds a dead-end pocket joined to the main cave by a throat 2 to 5 m wide, put the exit inside the pocket and span K nested crescent arches across the throat (outer, middle, inner), so natural bottlenecks become doorways.

**B. The non-entrapment rule**

The guarantee is that every switch can be reached in any order without opening any gate first.

1. Place the exit and compute all K shells before placing any switch.
2. Run a gate-blocked BFS flood fill from the spawn, with every tile that any shell overlaps (inflated by the player radius, 0.48 m) marked impassable.
   - **Seal check:** the exit must not be reachable with the gates closed, which proves no gap lets the orb squeeze past a ring, and must be reachable with them removed.
   - **No-bridge-plug check:** the area reachable with gates closed must be at least 75% of the open tiles. This rejects an exit whose outer ring has plugged a central artery and cut off a wing of the map. If either check fails, take the next candidate pocket.
3. Sample all K switches strictly from that reachable set, by geodesic farthest-point sampling (maximising walking distance from the spawn, the exit and the switches already placed).

A switch then cannot spawn inside a ring or in a corridor blocked by one. Add a fast depth 1 to 7 Vitest guardrail, and update [PracticeRooms.test.ts](../../src/level/PracticeRooms.test.ts) to treat gate tiles as blocked during switch validation. This is the guardrail from BUG-1, made strict.

**C. Legibility without a HUD**

In the default, masked darkness a player may find the sanctuary first or a switch first. Three cues make the number of switches and the locks remaining clear in either order.

1. **At the sanctuary: K concentric coloured gates.** Each ring has its own group id (0 to K-1) and its own high-contrast colour, paired with its switch. Walking a light up to the exit, whose static light illuminates the sanctuary, shows 1, 2 or 3 nested rings pulsing around the core, with no numbers. Pressing any switch, in any order, dissolves its ring at once (`Level.onSwitchPressed`, `NavGrid.unblockGroup`), so the sanctuary always shows the colours still unpressed. Sonar: closed rings give a faint coloured contour shimmer when a LIDAR wave sweeps them, so pinging toward the sanctuary from afar previews the arcs in the dark.
2. **At each switch: sibling lock satellites.** Surround each switch with K small orbiting or anchored motes: one bright one in the switch's own colour and K-1 smaller ones tinted with the other switches' colours, dimming or vanishing as those are pressed. The first switch a player finds in a dark cave then says, without text, how many switches there are and what colours the others have. They are in-world motes, not the HUD pips removed by O-4.
3. **On activation: a distant ring and a K-step cadence.** When a switch is pressed, fire one expanding coloured `LidarManager.ring` beacon at the exit's position on the unmasked LIDAR layer. Even across 60 m of dark rock the player sees a ring bloom where the seal broke, which teaches where the sanctuary is without a compass. Voice the activations as an unfinished-to-resolved cadence: the first switch is a root tone and a stone unlatch (unresolved), the second a rising fifth, and the last a full octave or triad bloom with a warm sub-bass release, announcing from anywhere in the cave that the sanctuary is open.

**Build notes** (from the code and the project rules)

- **Unmeasured claims.** The 0.2 ms distance-transform cost and "eliminates the placement failures" are assertions. Level build is not per-frame, so the cost matters little; the failure rate should be re-measured by the guardrail test.
- **Every cave changes.** The golden pins move and `OG_SEED` needs re-verifying, since Depth 1 placement changes too. The RNG fork (AGENT-1) lands in the same change, so caves are regenerated once.
- **Gates are tiles today.** `NavGrid` blocks gate tiles until their switch opens, and the Stalker's pathfinding relies on that. `LevelSkeleton` stores gate positions as tile lists and each gate is a 1x1 entity. Curved chain rings need a tile footprint for `NavGrid` and the BFS, plus a new non-tile body and renderer, which runs into the one-sprite `BaseEntity` and hardcoded skeleton arrays (ARCH-4). That is why this is M to L, not S.
- **Chords, not arcs.** The rings must be traced as chords; stroking PIXI arcs is forbidden by a CLAUDE.md gotcha and a guardrail test. The design already says so.
- **K colours.** They have to pass the skin ΔE rule against the other entity colours and stay clear of the sonar palette (JUICE-7).
- **Config check.** `numExits: 3` at standard size and `maxTotalLights: 40` are in [ProcGenLevelsConfig.ts](../../src/config/ProcGenLevelsConfig.ts) as stated. The one-static-light-per-exit-and-switch count was not re-checked.
- **Owner rules.** Nothing in this design is gated (O-2) and none of it involves touch input (O-1).

---

## 9. Decisions

### 9.1 Decided

| Question | Outcome | Decided by |
|---|---|---|
| Two-thumb touch controls? | Never (O-1). | Owner, 2026-12-08 |
| Should cosmetics or any customization ever be earned? | No. Nothing customizable is gated behind gameplay (O-2). | Owner, 2026-12-08 |
| Change steering feel? | Touch keeps the instant direction change unless playtesting says otherwise. Gamepad and mouse get selectable schemes, existing and thrust (O-3, FEEL-5). | Owner, 2026-12-08 |
| Buttons under the thrust scheme? | Controller: only Y and RB fire LIDAR, A is thrust, and A still skips cards. Mouse: Space fires LIDAR (FEEL-5). | Owner, 2026-12-08 |
| How is mouse steering settled? | By tuning toggles for hold-to-steer and direction snap, added as an enhancement (FEEL-7). | Owner, 2026-12-08 |
| Thrust heading when the stick is released? | No stick direction, no thrust. Force is applied only while the stick gives a direction (FEEL-5). | Owner, 2026-12-08 |
| Sentry reveal rule and HUD | Every Sentry for the reveal, no pips, depth on the pause screen only (O-4). | Owner, 2026-12-08 |
| What is the default experience, and what is the calm mode? | Hardcore is the default. Wander Mode ("Free Play") has no Stalkers and no light fade (L-1). | Locked (L-1 to L-3) |
| Should dark entities be hidden in the dark by default? | Yes, through Hardcore becoming the default (L-1). | Locked (L-1 to L-3) |
| Health notches on the light ring? | Prototype them behind a toggle and judge on a tablet (L-2). | Locked (L-1 to L-3) |
| Exits, gates and switches | One organic exit sanctuary, K switches, no switch ever behind a gate (L-3, section 8.7). | Locked (L-1 to L-3) |
| Does two-finger pinch zoom stay? | Yes. It is a zoom gesture, not a play control, and the only way to zoom on touch. | Owner, 2026-12-09 |
| Does O-1 cover gamepads? | No. Touch screens only. | Owner, 2026-12-09 |
| Steering: options or turn-rate? | Options as in O-3: touch keeps the snap, gamepad and mouse get existing and thrust schemes, turn-rate parked (FEEL-3). | Owner, 2026-12-09 |
| Does Y fire LIDAR in the existing scheme too? | Yes. Existing: A, Y, RB. Thrust: Y, RB (FEEL-5). | Owner, 2026-12-09 |
| Mouse with hold-to-steer off? | The ball always follows the cursor (FEEL-7). | Owner, 2026-12-09 |
| Sentry counts once all are required? | Lower them, tuned by playtesting (PLAY-10). | Owner, 2026-12-09 |
| Progress cue once the pips are gone? | The rising pitch per pickup (JUICE-12), shipped with the pip removal. | Owner, 2026-12-09 |
| Does `PRACTICE n / 3` go with the depth label? | Yes; it moves to the pause screen too (PLAY-12). | Owner, 2026-12-09 |
| Under L-1, does unmasked play remain? | Yes, as a Modes entry. JUICE-14 stays unscheduled. | Owner, 2026-12-09 |
| Does Wander Mode keep the 1.8 start zoom? | No. It starts at the normal zoom of 1. | Owner, 2026-12-09 |
| Reopen mesh lights (T12)? | Only if the Phase 0 reading shows the cost (PERF-3). | Owner, 2026-12-09 |
| Allow Planck in tests? | Not now. Pure extraction; a physics-contact suite only if contact bugs keep slipping through. CLAUDE.md unchanged. | Owner, 2026-12-09 |
| Fork the RNG streams? | Yes, in the same change as the sanctuary (1.11). | Owner, 2026-12-09 |
| Center-anchor all sprites? | Yes, now: the convention change in 1.2, with the CLAUDE.md gotcha updated. | Owner, 2026-12-09 |
| Chromatic split on stings? | Prototype behind a `?debug` toggle and judge by eye (JUICE-5). | Owner, 2026-12-09 |
| Light-out card tone | Wander Mode gets a gentler set; default play keeps the current lines. | Owner, 2026-12-09 |
| Keep the skin picker on the intro? | No. Remove it; Cool Cyan is the one loadout, then polish the intro (O-5, UI-1, #178, v0.6.0). | Owner, 2026-12-10 |
| Any customization at all? | Later: a dedicated screen for ball, light, trail and LIDAR colours, maybe post-processing switches (UI-2, #179, 1.1.0 after the release, spec first). | Owner, 2026-12-10 |

### 9.2 Follow-up work from the 2026-12-09 answers

No decision is open. These are the pieces of work the answers leave to be done, not questions.

| # | Follow-up | From |
|---|---|---|
| 1 | Tune the new Sentry spawn counts by playtesting, at Depth 1, Depth 3 and full size. | Decision 5 |
| 2 | Write the gentler light-out card set for Wander Mode. | Decision 15 |
| 3 | Mouse hold-to-steer off means "always follow the cursor": decide in play what happens when the cursor sits on the ball (today a pointer within the stop-zone stops steering). | Decision 4b |
| 4 | ~~Take the Phase 0 Lights-toggle reading; it decides whether PERF-3 goes ahead.~~ Done 2026-12-09: no cost, PERF-3 no-go (section 9.3). | Decision 10 |


### 9.3 Phase 0 results (2026-12-09)

The owner's iPad session (#146): iPad 7th gen, iPadOS 18.7.12, build a96a265, portrait 810x977, Hardcore on. Readings and analysis: [perf-history.md](../perf-history.md), "Phase 0 device session".

| Item | Result | Effect |
|---|---|---|
| PERF-1 to PERF-5, PERF-7, PERF-8 | Default play holds 59 fps at Depth 6, vsync-bound (frame p50 17 ms, 0 to 2% of frames over 25 ms); no toggle moves the frame time beyond timer noise. | PERF-3 no-go (owner rule). The rest parked: no frame cost to recover. PERF-2 untested at full-cave scale (1,084 segments read). |
| RISK-2 | No flash seen on entering a cave. | Keep the cheap ordering fix in 1.10, no urgency. |
| BUG-6 | The reveal edge expands round on the device. | The facet half is dropped; the retained flash stays in 1.5. |
| BUG-7 | iPadOS 18.7 supports `color-mix()`. | Dropped. |
| BUG-2 | Confirmed: the ball twitches with a finger held on it, though it roughly stays put. | 1.2 unchanged. |
| BUG-3 | Confirmed mechanism; the owner finds the pull on a double-tap mild ("jerk is too negative"). | Owner, 2026-12-09: not fixed. Plan item 1.4 (#141) closed, with FEEL-1, FEEL-4 and RISK-3. |
| BUG-4 | Confirmed on desktop. | 1.1 unchanged. |
| BUG-5 | Not reproduced (no stray pulse after a pad reconnect with A held). | Keep the pure-helper fix in 1.1 (cheap, tested); not urgent. |
| RISK-4 | Confirmed: a gamepad-only start leaves all audio off, music and SFX (owner, 2026-12-09). | Own issue (#158): fixed in PR #172 (one-tap prompt), confirmed on the iPad 2026-12-09. |
| FEEL-6 | Owner: keeping the momentum when letting go feels best, near the ball too (2026-12-09): a touch release never stops the ball. | Work in 1.8 (#142): drop the near-ball release stop on touch. |
| Card tone (out-of-tune item 5) | Owner: the text is fine. | No text work beyond the Wander set. |

Found in the same session, each with its own issue: SFX (the LIDAR ping) silent for a while and then back (#159; fixed in PR #169, confirmed on the iPad 2026-12-09); the light looks out several seconds before the light-out fires (#160). The tester also read the light fading during a run of pulses as LIDAR costing light; no code links the two (the 0.05 m/s burn clock was running; the readings show the light going from 6.4 to 1.5 m while standing still).

---

## 10. Item index

Every ID in this document, the plan item (section 8.6) that schedules it, and what it waits on. "Follow-up n" is a row in section 9.2. A dash means nothing is in the way. Added in the final pass; the scheduling comes from the plan, and the rows marked "no plan item" are gaps that pass found.

| ID | Item | Plan item | Waits on |
|---|---|---|---|
| ARCH-1 | Special surfaces vs the `TileKind` recipe | 4.6, as the prerequisite of PLAY-7 | - |
| ARCH-2 | Trail and sonar coupled to render objects | (a) 4.1, (b) 3.3, (c) no plan item | (c) the two glow modes: settle it with the retained mesh in 2.2, which is the proposed replacement for the timed path |
| ARCH-3 | Mixed anchors | 1.2 (convention change, decided) | - JUICE-11 depends on it. |
| ARCH-4 | One-sprite `BaseEntity`, hardcoded `LevelSkeleton` arrays | No plan item | Comes up in 1.11: curved gate rings need it (section 8.7 notes) |
| ARCH-5 | Half-finished singleton migration | 4.1 | - |
| ARCH-6 | `SkinManager` owns campaign progress | 4.1 | - |
| ARCH-7 | Player health lives in the light's radius | 4.1 | - |
| ARCH-8 | [World.ts](../../src/core/World.ts) coordinator size | 4.1 | - |
| ARCH-9 | Early return skips the input update | No plan item | Practically unreachable; neither audit proposes a change |
| ARCH-10 | `getAllLights()` allocates per frame | 2.5, with PERF-8 | - |
| AGENT-1 | One RNG stream, opaque golden hashes | 1.11 (decided: fork with the sanctuary) | - |
| AGENT-2 | 12-file ripple to add an entity | 4.1 | - |
| AGENT-3 | No physics-level tests | Not now (decided: pure extraction) | Contact bugs slipping through |
| AGENT-4 | Doc drift that passes [docRefs.test.ts](../../src/testing/docRefs.test.ts) | Done: the six claims fixed on 2026-12-09 | - |
| AGENT-5 | Guardrails match patterns, not invariants | 1.3 covers the solvability invariant. The regex limits have no plan item. | - |
| AGENT-6 | Dead presets escape knip | 4.1 | - |
| AGENT-7 | ~~Stick snap-back logic has no tests~~ | Done: #134 (PR #162) | - |
| BUG-1 | ~~No switch-reachability check~~ | Done: #135 (guardrail PR #163, placement re-roll PR #167); the sanctuary is still 1.11 | - |
| BUG-2 | Pointer stop-zone centered on the sprite's corner | 1.2 | - |
| BUG-3 | Each tap of a double-tap steers the ball | Closed (owner, 9.3) | - |
| BUG-4 | ~~Right-click sticks steering on~~ | Done: #134 (PR #162) | - |
| BUG-5 | ~~Gamepad reconnect reads held buttons as presses~~ | Done: #134 (PR #162) | - |
| BUG-6 | Map-reveal mask facets, flash geometry retained | 1.5 | - |
| BUG-7 | `color-mix()` has no fallback | 1.5. The pip case goes away with 1.9. | Which iPadOS version the test iPad runs |
| BUG-8 | ~~Contacts fire sounds and unlocks during transitions~~ | Done: #138 (PR #165) | - |
| BUG-9 | ~~A Stalker in continuous contact cannot sting twice~~ | Done: #138 (PR #165) | - |
| BUG-10 | Particle previewer binds a constant delta | 1.5 | - |
| RISK-1 | ~~Stick snap-back history stale inside the deadzone~~ | Done: #134 (PR #162) | - |
| RISK-2 | Hardcore mask added before its group | 1.6 | Phase 0 step-capture |
| RISK-3 | Touch handlers do not call `preventDefault` | Closed with BUG-3 (9.3); not seen on the iPad | - |
| RISK-4 | ~~Gamepad Start can leave music silent on iPadOS~~ | Done: #158 (PR #172), confirmed on the iPad | - |
| RISK-5 | Service worker takes over open pages | 1.5 | - |
| RISK-6 | ~~Half-exposed Stalker takes no pulse damage~~ | Done: #138 (PR #165) | - |
| RISK-7 | Trail particles clump at low frame rates | 2.1 | - |
| PERF-1 | Particles: no culling, one draw per effect, oversized texture | 2.1 | Phase 0 reading |
| PERF-2 | LIDAR glow strokes | 2.2 | Phase 0 reading |
| PERF-3 | Lights: sprite plus stencil mask | 2.3 | No-go: the reading showed no cost (9.3) |
| PERF-4 | `BloomCrtFilter` combine cost | 2.4 | Phase 0 reading |
| PERF-5 | Lightmap blend, wall overdraw, map-reveal cleanup | 2.5 | Phase 0 reading |
| PERF-6 | Hardcore rebuilds child lists every frame | 1.6 | - |
| PERF-7 | `DynamicLight` rebuilds its polygon every frame | 2.5 | - |
| PERF-8 | Per-frame allocations | 2.5 | - |
| JUICE-1 | Pulse wavefront ripple | 3.1 | iPad A/B behind the toggle |
| JUICE-2 | Light-out desaturate and crush | 3.2 | - |
| JUICE-3 | Iris transition | 3.2 | - |
| JUICE-4 | Stalker presence in the noise | 3.6 | - |
| JUICE-5 | Sting / gutter chromatic split | 3.7 | Judged by eye on the iPad |
| JUICE-6 | Luminance-weighted blue-noise grain | 2.4, with PERF-4 | The PERF-4 reading; the CRT-noise guardrail |
| JUICE-7 | Skin-paired sonar palettes (#118) | 3.3 | ARCH-2b |
| JUICE-8 | Torch flicker and ember afterglow | 3.5 | - |
| JUICE-9 | Dust in the light | 3.5 | - |
| JUICE-10 | Contour drips | 3.5 | Uses the timed glow path (ARCH-2c) |
| JUICE-11 | Velocity squash and wall-skim sparks | 3.5 | ARCH-3 (1.2) |
| JUICE-12 | Sentry pickup implosion and rising pitch | Pitch in 1.9; motes in 3.5 | - |
| JUICE-13 | Depth-band tint | 3.6 | - |
| JUICE-14 | "Creatures in the torchlight" | Not scheduled; unmasked play is kept unchanged | - |
| JUICE-15 | Diegetic health notches | 3.7 | Judged on a tablet (L-2) |
| JUICE-16 | Luminous menu cursor | 3.6 | - |
| JUICE-17 | Haptics | 3.6 | Check which browsers expose vibration |
| FEEL-1 | Tap-versus-drag threshold | Closed with BUG-3 (9.3) | - |
| FEEL-2 | Second thumb fires LIDAR | Rejected (O-1) | Never |
| FEEL-3 | Turn-rate steering | Parked (confirmed) | - |
| FEEL-4 | Pointer event unification | Closed with BUG-3 (9.3) | - |
| FEEL-5 | Selectable control schemes | 1.8 | - |
| FEEL-6 | Touch release inertia | 1.8 | - (owner: always coast, 9.3) |
| FEEL-7 | Mouse tuning toggles | 1.8, built first | Follow-up 3 (cursor on the ball) |
| PLAY-1 | Wander Mode | 1.10 | Follow-up 2 (the gentler card set) |
| PLAY-2 | Sentry Echoes on by default | 1.10 | - |
| PLAY-3 | Seed sharing | 4.2 | - |
| PLAY-4 | One exit sanctuary, K switches | 1.11, with the RNG fork | 1.3 first |
| PLAY-5 | Hush | 4.4 | A spec |
| PLAY-6 | Echo Flare | 4.5 | ARCH-2a (4.1); no tracking issue |
| PLAY-7 | Acoustic and luminous surfaces | 4.6 | ARCH-1, ARCH-7 (4.1); no tracking issue |
| PLAY-8 | Name and reward memory | 4.7 | - |
| PLAY-9 | Nothing customizable is gated | A rule, no work | - |
| PLAY-10 | All Sentries for the map reveal | 1.9 | Follow-up 1 (tune the counts) |
| PLAY-11 | Remove the Sentry pips | 1.9 | - |
| PLAY-12 | Depth on the pause screen only | 1.9 | - |
| UI-1 | Remove the intro skin picker; Cool Cyan only; intro polish (O-5, added 2026-12-10) | #178, v0.6.0 | Owner looks at the intro |
| UI-2 | Customization screen: ball, light, trail, LIDAR colours, post-processing switches (added 2026-12-10) | #179, 1.1.0 | A spec; UI-1; ARCH-6 (4.1); PERF-2 (2.2) for sonar colour; JUICE-7 / #118 may fold in |

**Open GitHub issues and where they sit here.** #118 (customizable sonar look) is JUICE-7 with ARCH-2b and the wall-cling part of PERF-2; its colour half overlaps UI-2 (#179), whose spec decides whether #118 folds in. #178 is UI-1. #96 and #97 (Stalker and light-out sound and art) and #119 (licensing audit) are in the park list in section 8.6.

---

## Appendix A. Provenance: the audits and how they compared

Historical record. Nothing here overrides sections 1 to 10.

### A.1 Sources

| Label in this document | What it is | Source files |
|---|---|---|
| **Gemini** | Gemini Carbon's audit, high effort | `gmni.md` (architecture, bugs, performance), `gmni2.md` (identity, juice, plan) |
| **Claude** | Claude Fable's audit, xhigh effort | `clde.md` (architecture, bugs, performance), `clde1.md` (identity, juice, plan) |
| **The Gemini merge** | Gemini Carbon's merge of the four files, made in Antigravity and merged to `main` as PR #131 | [2026-12-08-gemini-unified-audit.md](archive/2026-12-08-gemini-unified-audit.md) |
| **Owner** | Direction the project owner gave after the merges | O-1 to O-4 below |

"Gemini" and "Claude" below mean the two audits; "the Gemini merge" is the archived merge from PR #131. "The editor" is the author of the Claude merge.

### A.2 What each audit is like

| | Gemini | Claude |
|---|---|---|
| Coverage | Says it read all of `src/`, the docs, `.claude/`, the open issues and the build scripts. | Read the areas listed in the brief, then chased specific questions (PIXI mask internals, switch reachability, audio lifetimes). Did not finish comparing the README to the code, so it made no doc-drift claims. |
| Verification | Code reading only. Calls 9 bugs "confirmed" on that basis. | Ran `npm run check` in a scratch copy (passes) and a throwaway probe over 1,050 generated caves. Tags every claim as confirmed, suspected or needs-device. |
| Numbers | Gives specific millisecond savings per item. None are measured. | Gives no savings figures. Says what to measure first. |
| Stance on closed decisions | Reopens one (mesh lights) with a new argument. | Treats everything in [performance.md](../performance.md) under "Decided" as closed. |
| Ambition | Larger redesigns: new surfaces, a trail power, gate redesign, steering rewrite. | Smaller, safer steps: pure helpers with tests, one uniform at a time, modes as booleans. |
| Catches the other missed | Sprite-anchor steering bug, right-click stick, taps that steer the ball mid double-tap, contact events during transitions, stale doc claims, Stalker visible in the dark in normal play, LIDAR palette clash. | Gamepad reconnect edge, stick snap-back history, Hardcore per-frame child churn and first-frame mask order, the death-card tone for young players, fallback-placement rates. |

The two are complementary. Gemini found more; Claude proved more. The most useful single cross-check is the cave softlock: Gemini rated it critical from reading the code, and Claude's probe did not reproduce it in 1,050 caves.

### A.3 Contradictions, and how each resolved

| # | Topic | Gemini says | Claude says | Resolution |
|---|---|---|---|---|
| 1 | Cave softlocks | CRITICAL [C1]: gate rings can seal a tunnel and leave the switch unreachable, so caves can be unwinnable. | Low: probe of 1,050 caves (depths 1 to 7, 150 seeds each) found 0 with no reachable exit once gates open in order. | Both agree nothing guards the invariant, and that part is real: no runtime or test check exists, and [PracticeRooms.test.ts](../../src/level/PracticeRooms.test.ts) treats gate tiles as open (re-checked). The live softlock is unproven and, on the probe's evidence, rare or absent. Treat as **Medium: unguarded invariant**, and add the guardrail (BUG-1). The probe's output file lived in the earlier session's scratch space and is gone, so the guardrail test has to recreate it. |
| 2 | A switch behind a gate | A defect (part of C1). | Desirable depth: only 3 of 1,050 caves have one, so puzzles are "trivially chainable". Wants more ("gate chains"). | Compatible. A switch behind another gate is fine when a solvable opening order exists, and a softlock when none does. The same solvability check serves both: it is the guardrail for BUG-1 and the enabler for gate chains. **Locked (L-3):** no switch may sit inside or behind any gate. That rules out gate chains, and the same check becomes the non-entrapment guardrail. |
| 3 | Movement momentum | `instantlyChangeDirection: true` overwrites the velocity direction on any stick tilt, so inertia only exists after letting go. "Kills physical weight." | "Constant-force movement carries you through dark turns. Rich, unmeasured on touch." | Gemini's description of the code is right (re-checked: `Player.applyDirectionalForce` sets the velocity to the steering direction at the current speed on every step while the flag is on). Whether that is a problem is a feel decision. It is already a config flag, **Decided (O-3):** touch keeps the instant change unless playtesting says otherwise, and gamepad and mouse get selectable schemes (FEEL-5) so the feel is settled by play. |
| 4 | Lights as meshes | Do it [P2]: sample the gradient on the existing fan mesh, drop the sprite and both stencil passes. Est. 1.5 to 2.5 ms GPU. | Closed: [performance.md](../performance.md) lists `PIXI.Mesh` lights (T12) as no-go; measure the mask cost first. | [performance.md:110](../performance.md) says "reopen only with new readings". T12 was rejected because it would only cut CPU and the iPad is not CPU-bound. Gemini's argument is different (GPU fill and draw calls), which is a fair reason to look again, but it comes with no reading. **Measure first** (Lights toggle and draw count at Depth 6), then decide. **Decided (owner, 2026-12-09):** reopen only if that reading shows the cost. |
| 5 | The bloom/CRT post chain | 1 to 2 ms available [P3]: the per-pixel `highp sin()` noise is expensive on the A10; replace with a noise texture and inline the Kawase blur. | "Already tight, don't chase": one combine shader, half-resolution blur. | Unmeasured either way. [performance.md](../performance.md) already lists "Bloom OFF / CRT OFF on the shipped half-resolution build" as a missing reading, and the `?debug` toggles exist. Take that reading: if CRT off saves about 1 ms or more, P3 is live. Note that [configInvariants.test.ts](../../src/testing/configInvariants.test.ts) pins CRT noise, so a change needs the guardrail updated on purpose. |
| 6 | Chromatic aberration | Add a ±1 px R/B split in a thin band behind the pulse wavefront, and a ±1.5 px split near screen edges during a sting or a gutter dip. | Avoid chromatic aberration across the whole frame. | The band-limited split behind the wavefront does not conflict. The sting/gutter edge split is the contested one: it is confined to the edges and brief, but it does touch the whole frame's shader path. Prototype it behind a `?debug` toggle and judge by eye. **Decided (owner, 2026-12-09):** prototype and judge. |
| 7 | Gating and unlocks | Keep rewards cosmetic. Proposes an "Abyssal Rift" exit that unlocks a sonar or skin cosmetic milestone. | "Gating anything. CLAUDE.md already forbids it." Skins should never be gated. | **Claude misread the rule.** The CLAUDE.md line "never gate unlocks" is shorthand for [gameplay-systems.md:137](../gameplay-systems.md): "never add shake to gate unlocks". It is about screen shake, not about locking content. Nothing in the project rules forbids unlocks. Both audits do agree that power (speed, LIDAR cooldown, health) must never be gated. **Decided (O-2):** nothing customizable is gated behind gameplay, so the Rift exit's cosmetic unlock is out. |
| 8 | Physics in tests | Enable headless Planck in Vitest [AGENT-3]: it is deterministic pure JS, and `Player` and `CollisionDispatcher` have no tests because of the ban. | Extract pure helpers and test those. | The project rule is explicit (CLAUDE.md Tests: "no ... Planck stepping"). Pure extraction fits the rule and covers the input bugs. It does not cover contact-level bugs (BUG-8, BUG-9), which is Gemini's point. **Decided (owner, 2026-12-09):** pure extraction now, and a separate small physics-contact suite only if contact bugs keep slipping through. The CLAUDE.md rule stays. |
| 9 | Health display | The light is the health. Zero HUD is the identity. | Add three small notches on the light's own ring. | Mild. The notches are in-world, not a HUD bar, but they are still a counter. **Locked (L-2):** prototype them behind a toggle and judge readability on a tablet. |
| 10 | Service worker risk | Not raised. | The findings table says lazy loading was not checked; the working notes say it was, and there is none. | Re-checked: no dynamic `import()` anywhere in `src/`. The risk is a stale session, not broken chunks (RISK-5). |
| 11 | Sentry pickup feedback | Sentry pickups have zero feedback; proposes an inward "implosion" because outward bursts washed out in playtesting. | "Positive feedback may be thin"; not verified. | [gameplay-systems.md:117](../gameplay-systems.md) records the history: "Sentry pickups deliberately have no juice: it was invisible in playtesting." Gemini's inward pull plus a rising pitch is the proposal that takes that earlier result into account. |
| 12 | First three tickets | Touch/controller overhaul, then solvability plus RNG fork, then a GPU pass. | Reconnect-edge fix, then the wavefront ripple, then the reachability guardrail. | Only the solvability guardrail is in both. Section 8.6 gives a combined recommendation and keeps both original lists. |

### A.4 Findings both audits made independently

Independent agreement is the strongest signal in this document. These are merged in the sections below.

| Finding | Unified ID |
|---|---|
| No check that a switch is reachable with gates closed | BUG-1 |
| Touch handlers do not call `preventDefault` on `touchstart` / `touchend`, so compatibility mouse events can follow a tap | RISK-3 |
| The `.instance` to `LevelContext.services` migration is half-done | ARCH-5 |
| The two LIDAR glow modes (retained chunks vs timed re-stroke) are separate code paths, and the timed one is the slow one | ARCH-2, PERF-2 |
| Guardrails check source patterns and names, and miss gameplay invariants | AGENT-5 |
| Each light costs a sprite plus stencil mask draws | PERF-3 |
| `EdgeGlowSegment` strokes every sub-segment separately | PERF-2 |
| One `ParticleContainer` per effect means one draw per effect | PERF-1 |
| The pure seams (`GameFlow`, `NavGrid`, `StalkerBrain`) and table-driven contact routing are the strongest part of the codebase | section 2 |
| The pulse wavefront should ripple the image, via one uniform in the existing combine shader | JUICE-1 |
| Dust motes visible only inside light, in one shared container | JUICE-9 |
| A calmer mode for the younger players, as a Modes entry | PLAY-1 |
| Sentries and trail growth are abstract and under-used | section 7.5 |
| Gate puzzles and exits lack depth | section 7.4 item 7, PLAY-4 |
| Skins should carry more identity | JUICE-7, PLAY-9 |
| Avoid: weapons, enemy bloat, currencies and stat progression, minimaps, HUD meters, lifting the blacks | section 8.5 |

### A.5 Where the Gemini merge and the owner differed

**What O-1 removed.** Three things in the first version of this document came from Gemini's "Two-Thumb iPad Touch Harmony" proposal: the second-thumb LIDAR tap (FEEL-2), the claim that steering with one thumb while double-tapping with the other is a bug (BUG-3 part 2), and the plan item built on them (1.4, and Gemini's first ticket).

**Where the Gemini merge and the owner's direct statements differ.** In each case this document follows the owner.

| Topic | Gemini merge | Applied here |
|---|---|---|
| Two-thumb touch | Proposes a second-thumb LIDAR tap and "two-thumb iPad touch harmony" in six places, including its first ticket. | Rejected (O-1). |
| Steering | Its plan replaces the instant direction snap with turn-rate steering. | Touch keeps the snap; gamepad and mouse get selectable schemes; turn-rate steering is parked (O-3). |
| Sentry reveal today | Describes "collecting all Sentries triggers map reveal" as current behaviour. | The code uses a fraction (3 of 7 at Depth 1). O-4 is what changes it to all. |
| "Pips" | Proposes "resonance pips" orbiting each switch (section 8.7). | Kept: those are in-world motes. The pips O-4 removes are the HUD row. |

### A.6 Direction as first recorded, and its effect on the merge

| # | Direction | Effect on this document |
|---|---|---|
| O-1 | **Red line: no two-thumb touch controls, ever.** Touch play is one finger. Any proposal that needs a second thumb is rejected, and finding one is to be reported to the owner immediately. | FEEL-2 rejected. The two-thumb half of BUG-3 withdrawn. Plan item 1.4 reduced to one-finger work. Added to the avoid list (section 8.5). |
| O-2 | **Nothing customizable is gated behind gameplay.** | Contradiction 7 closed. The Rift exit (PLAY-4) loses its cosmetic unlock. PLAY-9 becomes a rule. |
| O-3 | **Control schemes.** Touch may need to keep the instant direction change; whether letting go should leave the ball with inertia is to be playtested. Gamepad and mouse get selectable schemes so they can be compared by playing: (1) the existing controls, (2) a thrust scheme where the stick sets orientation and a button such as A applies impulse or force, with LIDAR moving (perhaps to Y). Players may simply have preferences. | Contradiction 3 closed in favour of options. New FEEL-5 and FEEL-6. FEEL-3 parked. |
| O-4 | **Sentries and HUD.** Every Sentry must be caught for the map reveal. Remove the Sentry pips from the UI. Remove the depth from the main UI and show it on the pause screen only. | New PLAY-10, PLAY-11, PLAY-12 and plan item 1.9. |

| # | Decision | Effect on this document |
|---|---|---|
| L-1 | **Hardcore becomes the default experience; Wander Mode is "Free Play".** What is Hardcore today (entities hidden outside the player's light by `LightFalloffFilter` while LIDAR and map reveals stay unmasked, start zoom 1.8, clear zoom 1.3, and the whole cave mapped when the last Stalker dies) becomes the canonical default. Wander Mode is the relaxed mode in the Modes drawer: no Stalkers and `lightFade: 0`, a pressure-free sandbox for the 8 to 13 year olds and for calm sessions on the same engine. Stated payoff: dark Stalkers and unlit gates no longer show through rock, every default player gets the full-cave clear reveal, and Hardcore lightmap polish (PERF-6, RISK-2) becomes main-path work. | Resolves out-of-tune items 1 and 4. Decides PLAY-1 (Wander). Supersedes JUICE-14. Raises RISK-2 and PERF-6. New plan item 1.10. |
| L-2 | **Prototype diegetic health-ring notches.** Three subtle perimeter notches or arcs on the player light's ring, for the 3-sting budget in `LightHealth`, behind a config or debug toggle, to evaluate tablet readability alongside the radius shrink and low-light guttering. | Closes contradiction 9 in favour of a prototype. JUICE-15 and plan item 3.7. |
| L-3 | **One organic exit sanctuary with K non-entrapped switches.** Replace the rigid 5x5 and 7x7 square gate cages and the redundant multi-exit caves with one organic exit sanctuary locked by K nested inner gates and switches (K scaling with depth), backed by a strict gate-blocked BFS rule that no switch is ever inside or behind any gate. | Resolves out-of-tune items 3 and 7. Rewrites PLAY-4: gate chains and Rift exits are out. Closes contradiction 2. Makes the BUG-1 guardrail mandatory. New section 8.7 and plan item 1.11. |

### A.7 Ticket orders as each source proposed them

| | Gemini's order | Claude's order |
|---|---|---|
| 1 | Center-anchor entities plus the touch/controller overhaul (C2, C3, C4, turn-rate steering): "felt within 5 seconds of booting". Its second-thumb LIDAR tap is rejected under O-1. | Reconnect-edge fix with a pure helper and tests: smallest change, immediate controller trust, makes `InputManager` safe to edit. |
| 2 | Cave solvability guardrail plus forked blueprint RNG. | Wavefront ripple as one uniform behind a `?debug` toggle, A/B'd on the iPad. |
| 3 | GPU pass: particle culling and mipmaps, blue-noise filter, retained LIDAR mesh. | Switch-reachability guardrail, then a gate-chain spec. |

**The Gemini merge ordered them:** (1) input, center-anchoring and touch, which included the two-thumb LIDAR tap (rejected under O-1) and turn-rate steering (parked under O-3); (2) Hardcore as the default plus Wander Mode, with the `LightRenderPipeline` fixes; (3) the single-exit sanctuary with its solvability guardrail.

---

## Appendix B. Where each original item went

**Not available to either audit.** Both note that the shared Google Notebooks were not attached; Claude adds that the Gemini session runs were not available to it either. Neither used them.

**Issue numbers.** Gemini cites #89, #90, #96, #97, #118 and #119. Re-checked on 2026-12-09: #96, #97, #118 and #119 are open and are the only open issues; #89 and #90 return "deleted" from GitHub, so special surfaces (PLAY-7) and the trail power (PLAY-6) have no tracking issue.

| Original | Unified |
|---|---|
| Gemini ARCH-1 | ARCH-1 |
| Gemini ARCH-2 | ARCH-2 |
| Gemini ARCH-3 | ARCH-3, BUG-2 |
| Gemini ARCH-4 | ARCH-4 |
| Gemini ARCH-5 | ARCH-5, ARCH-6 |
| Gemini ARCH-6 | ARCH-7 |
| Gemini maintainability 1 to 6 | AGENT-1, AGENT-2, AGENT-3, AGENT-4, AGENT-5 and AGENT-6, ARCH-8 |
| Gemini C1 to C9 | BUG-1, BUG-2, BUG-3, BUG-4, BUG-6, BUG-7, BUG-8, BUG-9, BUG-10 |
| Gemini R1 to R4 | RISK-3, RISK-4, RISK-6, RISK-7 |
| Gemini P1 to P5 | PERF-1, PERF-3, PERF-4, PERF-2, PERF-5 |
| Gemini "out of tune" 1 to 4 | Section 7.4 items 1 to 4 |
| Gemini mechanics table | Section 7.5 |
| Gemini juice A1, A2, A3 | JUICE-1, JUICE-6, JUICE-5 |
| Gemini juice B1, B2, B3 | JUICE-14, JUICE-7, JUICE-8 |
| Gemini juice C1, C2, C3 | JUICE-9, FEEL-3 and JUICE-11, JUICE-12 |
| Gemini juice D1, D2 | FEEL-1, FEEL-2 (rejected under O-1), JUICE-7 (preview) |
| Gemini expansions 1 to 4 | PLAY-1 and PLAY-2, PLAY-6, PLAY-7, PLAY-4 |
| Gemini plan 1.1 to 4.3 and park | Section 8.6 |
| Claude architecture table | ARCH-5, ARCH-2c, ARCH-9, ARCH-10 |
| Claude maintainability gaps | AGENT-5, AGENT-7, BUG-1, ARCH-2c |
| Claude confirmed bugs | BUG-5, BUG-1 |
| Claude suspected bugs | RISK-1, RISK-2, RISK-3, RISK-5 |
| Claude performance table | PERF-3, PERF-2, PERF-1, PERF-6, PERF-7, PERF-8 |
| Claude "already tight" and working-note checks | Section 2, section 6 |
| Claude "out of tune" | Section 7.4 items 5 to 9 |
| Claude mechanics table and emergent moments | Section 7.5 |
| Claude juice list | JUICE-1, 2, 3, 4, 8, 9, 10, 13, 15, 16, 17; section 8.1 |
| Claude expansions | PLAY-5, PLAY-3, PLAY-1, PLAY-4, PLAY-9, PLAY-8 |
| Claude avoid list | Section 8.5; the "gating" line is corrected in Appendix A.3, contradiction 7 |
| Claude plan, park list, first tickets | Section 8.6 |
| Gemini merge (PR #131): locked decisions | L-1, L-2, L-3; plan items 1.10, 1.11, 3.7 |
| Gemini merge: Part 2 section 5 (gate redesign) | Section 8.7 |
| Gemini merge: ARCH-1 to ARCH-7 | ARCH-5 and ARCH-6; ARCH-2 (b, c); ARCH-1; ARCH-2a and ARCH-7; ARCH-3; ARCH-4; ARCH-8, ARCH-9, ARCH-10 and PERF-8 |
| Gemini merge: BUG-1 to BUG-11 | BUG-1, BUG-2, BUG-3 (two-thumb half withdrawn), BUG-5, BUG-4, BUG-6, BUG-7, BUG-8, BUG-9, BUG-10, RISK-1 |
| Gemini merge: RISK-1 to RISK-6 | RISK-3, RISK-2, RISK-4, RISK-6, RISK-7, RISK-5 |
| Gemini merge: PERF-1 to PERF-7 | PERF-3, PERF-2, PERF-1, PERF-4, PERF-6, PERF-5, PERF-7 and PERF-8 |
| Gemini merge: "Known Cave" retry trace, measurement protocol, particle-sharing limit | PLAY-8, section 6 intro, PERF-1 |
| Gemini merge: two-thumb touch items | Not carried over (O-1) |
| Owner direction, 2026-12-08 | O-1 to O-4; FEEL-5, FEEL-6, FEEL-7; PLAY-9 to PLAY-12; plan items 1.4, 1.8, 1.9; section 9.1 |

### B.1 What the final pass changed (2026-12-09)

The base is [2026-12-08-claude-unified-audit.md](archive/2026-12-08-claude-unified-audit.md). Every row, bullet and plan item of the Gemini merge was checked against it. No finding was missing. The base's IDs are unchanged. What was added or corrected:

| Change | Where |
|---|---|
| Details only the Gemini merge had: the player-view mask stays when lights move to the fan mesh, and the fill estimate | PERF-3 |
| `mediump` colour math and the saved third render target | PERF-4 |
| The estimated cost of the retained mesh itself | PERF-2 |
| The `${seed}/surfaces` sub-stream | AGENT-1 |
| Hush stated in both directions (quiet shrinks what Stalkers hear, impacts and pings carry further) | PLAY-5 |
| The map-reveal reading that [performance.md](../performance.md) lists as missing | Phase 0 |
| Two risks the Gemini merge scheduled and the base plan did not | Plan 1.5 (RISK-5, RISK-6) |
| A finding neither plan scheduled | Plan 4.1 (AGENT-6) |
| PLAY-2 was scheduled twice (1.10 and 4.2) | Plan 4.2 |
| "Timers outside Hardcore" no longer made sense once Hardcore is the default | Section 8.5 |
| Three wrong section references | Appendix A.4 |
| FEEL rows put in number order | Section 8.3 |
| "The document on main" renamed "the Gemini merge", since both merges are on `main` now | Throughout |
| The item index, including five findings with no plan item | Section 10 |
| Issue states re-checked, and the check that the code has not changed since `f7c8014` | Appendix, header |

Not carried over from the Gemini merge, by owner direction: its two-thumb touch items (O-1), turn-rate steering as planned work (O-3, parked as FEEL-3), and its statement that collecting all Sentries triggers the map reveal today (the code uses a fraction; O-4 is what changes it).

### B.2 Owner answers (2026-12-09)

The owner answered all 15 open decisions. They are recorded in section 9.1 and applied to every item they touch: contradictions 4, 6 and 8; ARCH-3, BUG-2, AGENT-1, AGENT-3; out-of-tune items 5 and 8; JUICE-5, JUICE-11, JUICE-12, JUICE-14; FEEL-3, FEEL-5, FEEL-7; PLAY-1, PLAY-10, PLAY-12; plan items 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 2.3, 3.5, 3.7 and the park list; and the item index. One placement is the editor's, not the owner's: the rising pitch (the sound half of JUICE-12) moves into plan item 1.9, because once the pips are gone it is the only progress cue.

### B.3 Restructure (2026-12-09)

| Change | Where |
|---|---|
| Owner direction and locked decisions moved to the top as clean specs (section 1); their bookkeeping moved to Appendix A.5 and A.6 | Section 1, Appendix A |
| The audit comparison, contradictions and independent findings moved here from section 1 | Appendix A.2 to A.4 |
| Model attribution removed from the spec tables (the Source and From columns); evidence kept | Sections 2 to 8 |
| Decided items rewritten as specs without the debate: BUG-1, BUG-3, AGENT-1, AGENT-3, PERF-1 to PERF-4, JUICE-1, JUICE-5, JUICE-9, JUICE-14, JUICE-15, FEEL-5, PLAY-1, PLAY-4, PLAY-10, out-of-tune items 1 and 3 to 8, three mechanics rows; sections 7.1, 7.3, 8.1 and the Phase 0 intro | Throughout |
| FEEL-2 (rejected under O-1) reduced to a retired-ID note | Section 8.3 |
| Concrete details grafted from the archived Gemini merge, all checked against `src/`: `OpenTilePool`, `stickPrevMag` / `stickLastPollTime`, `playerViewMask` on `PIXI.Texture.WHITE`, `playerViewGroup`, `gestureSeen` / `musicAllowed`, `HTMLMediaElement`, `BatchableGraphics`, `lightmapSprite` with `blendMode = 'add'`, `FlowLabels.caveDebugLine`, `halfKernels` / `halfPixelSize`, the camera rate formula, the guardrail regex, `ColorUtils.rgbToBgr`, `EdgeRevealLayer`, `HardcoreConfig.startZoom` / `clearZoom`, `Level.revealCleared`, `vibrationActuator` | Sections 1 to 8 |
| Nothing grafted that O-1 to O-4 or the 2026-12-09 answers reject: no second-finger input, no turn-rate steering as planned work, no Sentry pips, no cosmetic unlocks, no headless Planck suite | |
| File references turned into links to the source, with line anchors | Throughout |
| This file added to [docRefs.test.ts](../../src/testing/docRefs.test.ts); the two merges moved to `archive/`, which the test does not read | [docRefs.test.ts](../../src/testing/docRefs.test.ts) |
| The six stale claims in AGENT-4 fixed in the docs and code comments | AGENT-4, plan item 4.1, section 10 |
| Adversarial verification patch: removed leftover "cosmetic" reward wording (O-2), qualified PLAY-6's touch trigger under O-1, noted Light.ts / HardcoreMask / ModeSettingsData / DebugConfig guardrails, linked missing files (`FlowLabels.ts`, `SkinsConfig.ts`, `LidarConfig.ts`, `Sentry.ts`, `positive-aphorisms.txt`, `package.json`, `ASSETS.md`), and linked `PLAY-7` to `ARCH-7` | Sections 3, 4, 6, 8, 10 |
| Wave 1 struck through as done (2026-12-09): #134 (BUG-4, BUG-5, RISK-1, AGENT-7), #135 (BUG-1), #138 (BUG-8, BUG-9, RISK-6), #160 | Plan items 1.1 to 1.3 and 1.5, section 10 |
