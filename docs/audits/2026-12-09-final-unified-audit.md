# Echoes: unified audit and plan (final)

**Status: source of truth.** Use this document to define issues and to record gameplay enhancements. The two files it was built from stay beside it, marked superseded: `2026-12-08-claude-unified-audit.md` and `2026-12-08-gemini-unified-audit.md`.

Final pass on 2026-12-09. It takes the Claude merge as its base and checks the Gemini merge against it line by line. What that pass changed is listed at the end of the appendix.

**Where the content comes from.** Two independent, read-only audits of the same commit (`f7c8014`, "Tune Stalkers across depths", 114 commits), then one merge of them by each model:

| Label in this document | What it is | Source files |
|---|---|---|
| **Gemini** | Gemini Carbon's audit, high effort | `gmni.md` (architecture, bugs, performance), `gmni2.md` (identity, juice, plan) |
| **Claude** | Claude Fable's audit, xhigh effort | `clde.md` (architecture, bugs, performance), `clde1.md` (identity, juice, plan) |
| **The Gemini merge** | Gemini Carbon's merge of the four files, made in Antigravity and merged to `main` as PR #131 | `2026-12-08-gemini-unified-audit.md` |
| **Owner** | Direction the project owner gave after the merges | O-1 to O-4 below |

Every finding from all four audit files is in here once. Where both audits describe the same thing, the rows are merged and both explanations are kept. Where they contradict each other, section 1.2 states both positions and how the contradiction resolves. The Gemini merge added three locked product decisions and a gate redesign that neither audit contained; those are L-1 to L-3 and section 8.7. The owner's direction overrides both audits and the Gemini merge where they differ from it.

**The code has not moved.** Nothing under `src/`, `public/` or `scripts/` changed between `f7c8014` and this pass (checked with git), so the line numbers and findings still describe the current code.

**Using this for issues.**

- An issue cites the ID from this document (`BUG-3`, `PLAY-10`). Section 10 lists every ID with the plan item that schedules it and what it waits on.
- The IDs here are the same as in the Claude merge. The Gemini merge reuses the same prefixes with different numbers (its BUG-4 is BUG-5 here), so never cite an ID from that file. The appendix maps its IDs to these.
- The Gemini merge still contains two-thumb touch proposals. They are rejected (O-1) and are not in this document as work to do.
- New enhancements go in as a new row with the next free number in their family (`JUICE-18`, `PLAY-13`), a line in the plan (section 8.6) and a row in section 10. New owner decisions go in section 9.
- All 15 open decisions were answered by the owner on 2026-12-09 (section 9.1, "Owner, 2026-12-09"). Section 9.2 now holds only the follow-up work those answers create.

## How to read this

**Source** says who raised an item: **Both**, **Gemini** or **Claude**.

**Evidence** says how well it is supported:

| Evidence | Meaning |
|---|---|
| Measured | A test run or probe produced it. Only two things qualify: Claude's `npm run check` and Claude's 1,050-cave probe. |
| Code | Read from source by the audit. "Re-checked" means I re-read those lines in `f7c8014` while merging and they say what the audit claims. A re-check confirms the mechanism in code, not the effect on a device. |
| Estimate | A number reasoned from code with no reading behind it. **Every millisecond figure from Gemini is an estimate.** Neither audit had iPad measurements. |
| Judgment | A call about feel, tone or taste. |

**IDs.** Items have unified IDs (`BUG-`, `RISK-`, `ARCH-`, `AGENT-`, `PERF-`). Gemini's original IDs (C1 to C9, R1 to R4, P1 to P5, ARCH-1 to ARCH-6) are shown in square brackets so its plan references still resolve.

**Line numbers** are valid at `f7c8014`.

---

## Owner direction (2026-12-08)

Given by the project owner after the first version of this document. These override anything below from either audit. Rows they change are marked "Owner" or carry the O-number.

| # | Direction | Effect on this document |
|---|---|---|
| O-1 | **Red line: no two-thumb touch controls, ever.** Touch play is one finger. Any proposal that needs a second thumb is rejected, and finding one is to be reported to the owner immediately. | FEEL-2 rejected. The two-thumb half of BUG-3 withdrawn. Plan item 1.4 reduced to one-finger work. Added to the avoid list (section 8.5). |
| O-2 | **Nothing customizable is gated behind gameplay.** | Contradiction 7 closed. The Rift exit (PLAY-4) loses its cosmetic unlock. PLAY-9 becomes a rule. |
| O-3 | **Control schemes.** Touch may need to keep the instant direction change; whether letting go should leave the ball with inertia is to be playtested. Gamepad and mouse get selectable schemes so they can be compared by playing: (1) the existing controls, (2) a thrust scheme where the stick sets orientation and a button such as A applies impulse or force, with LIDAR moving (perhaps to Y). Players may simply have preferences. | Contradiction 3 closed in favour of options. New FEEL-5 and FEEL-6. FEEL-3 parked. |
| O-4 | **Sentries and HUD.** Every Sentry must be caught for the map reveal. Remove the Sentry pips from the UI. Remove the depth from the main UI and show it on the pause screen only. | New PLAY-10, PLAY-11, PLAY-12 and plan item 1.9. |

**What O-1 removed.** Three things in the first version of this document came from Gemini's "Two-Thumb iPad Touch Harmony" proposal: the second-thumb LIDAR tap (FEEL-2), the claim that steering with one thumb while double-tapping with the other is a bug (BUG-3 part 2), and the plan item built on them (1.4, and Gemini's first ticket).

**What the game does today.** There is no two-thumb control in the code. Touch play is one finger: hold to steer, flick to swipe, double-tap for LIDAR. The only multi-touch input is the two-finger pinch zoom. A second finger starts the pinch and suspends steering until all fingers lift, and `docs/rendering-and-input.md:41-43` documents that as the design. Pinch zoom stays (owner, 2026-12-09): it is a zoom gesture, not a play control, and it is the only way to zoom on a touch screen.

**Scope of O-1.** The rule covers touch screens only (owner, 2026-12-09). A gamepad uses both thumbs by nature: today's pad controls are the left stick plus A or RB, and the thrust scheme in O-3 is the stick plus A.

### Locked product decisions from the Gemini merge (PR #131)

These three come from the "Locked Product Decisions (2026-12-08)" block of the Gemini merge, which the owner merged to `main`. They were not stated to the editor directly; they are taken from that document as written.

| # | Decision | Effect on this document |
|---|---|---|
| L-1 | **Hardcore becomes the default experience; Wander Mode is "Free Play".** What is Hardcore today (entities hidden outside the player's light by `LightFalloffFilter` while LIDAR and map reveals stay unmasked, start zoom 1.8, clear zoom 1.3, and the whole cave mapped when the last Stalker dies) becomes the canonical default. Wander Mode is the relaxed mode in the Modes drawer: no Stalkers and `lightFade: 0`, a pressure-free sandbox for the 8 to 13 year olds and for calm sessions on the same engine. Stated payoff: dark Stalkers and unlit gates no longer show through rock, every default player gets the full-cave clear reveal, and Hardcore lightmap polish (PERF-6, RISK-2) becomes main-path work. | Resolves out-of-tune items 1 and 4. Decides PLAY-1 (Wander). Supersedes JUICE-14. Raises RISK-2 and PERF-6. New plan item 1.10. |
| L-2 | **Prototype diegetic health-ring notches.** Three subtle perimeter notches or arcs on the player light's ring, for the 3-sting budget in `LightHealth`, behind a config or debug toggle, to evaluate tablet readability alongside the radius shrink and low-light guttering. | Closes contradiction 9 in favour of a prototype. JUICE-15 and plan item 3.7. |
| L-3 | **One organic exit sanctuary with K non-entrapped switches.** Replace the rigid 5x5 and 7x7 square gate cages and the redundant multi-exit caves with one organic exit sanctuary locked by K nested inner gates and switches (K scaling with depth), backed by a strict gate-blocked BFS rule that no switch is ever inside or behind any gate. | Resolves out-of-tune items 3 and 7. Rewrites PLAY-4: gate chains and Rift exits are out. Closes contradiction 2. Makes the BUG-1 guardrail mandatory. New section 8.7 and plan item 1.11. |

**Where the Gemini merge and the owner's direct statements differ.** In each case this document follows the direct statement and lists the difference in section 9 for confirmation.

| Topic | Gemini merge | Applied here |
|---|---|---|
| Two-thumb touch | Proposes a second-thumb LIDAR tap and "two-thumb iPad touch harmony" in six places, including its first ticket. | Rejected (O-1). |
| Steering | Its plan replaces the instant direction snap with turn-rate steering. | Touch keeps the snap; gamepad and mouse get selectable schemes; turn-rate steering is parked (O-3). |
| Sentry reveal today | Describes "collecting all Sentries triggers map reveal" as current behaviour. | The code uses a fraction (3 of 7 at Depth 1). O-4 is what changes it to all. |
| "Pips" | Proposes "resonance pips" orbiting each switch (section 8.7). | Kept: those are in-world motes. The pips O-4 removes are the HUD row. |

---

## 1. Comparing the two audits

### 1.1 What each audit is like

| | Gemini | Claude |
|---|---|---|
| Coverage | Says it read all of `src/`, the docs, `.claude/`, the open issues and the build scripts. | Read the areas listed in the brief, then chased specific questions (PIXI mask internals, switch reachability, audio lifetimes). Did not finish comparing the README to the code, so it made no doc-drift claims. |
| Verification | Code reading only. Calls 9 bugs "confirmed" on that basis. | Ran `npm run check` in a scratch copy (passes) and a throwaway probe over 1,050 generated caves. Tags every claim as confirmed, suspected or needs-device. |
| Numbers | Gives specific millisecond savings per item. None are measured. | Gives no savings figures. Says what to measure first. |
| Stance on closed decisions | Reopens one (mesh lights) with a new argument. | Treats everything in `docs/performance.md` under "Decided" as closed. |
| Ambition | Larger redesigns: new surfaces, a trail power, gate redesign, steering rewrite. | Smaller, safer steps: pure helpers with tests, one uniform at a time, modes as booleans. |
| Catches the other missed | Sprite-anchor steering bug, right-click stick, taps that steer the ball mid double-tap, contact events during transitions, stale doc claims, Stalker visible in the dark in normal play, LIDAR palette clash. | Gamepad reconnect edge, stick snap-back history, Hardcore per-frame child churn and first-frame mask order, the death-card tone for young players, fallback-placement rates. |

The two are complementary. Gemini found more; Claude proved more. The most useful single cross-check is the cave softlock: Gemini rated it critical from reading the code, and Claude's probe did not reproduce it in 1,050 caves.

### 1.2 Contradictions, and how each resolves

| # | Topic | Gemini says | Claude says | Resolution |
|---|---|---|---|---|
| 1 | Cave softlocks | CRITICAL [C1]: gate rings can seal a tunnel and leave the switch unreachable, so caves can be unwinnable. | Low: probe of 1,050 caves (depths 1 to 7, 150 seeds each) found 0 with no reachable exit once gates open in order. | Both agree nothing guards the invariant, and that part is real: no runtime or test check exists, and `PracticeRooms.test.ts` treats gate tiles as open (re-checked). The live softlock is unproven and, on the probe's evidence, rare or absent. Treat as **Medium: unguarded invariant**, and add the guardrail (BUG-1). The probe's output file lived in the earlier session's scratch space and is gone, so the guardrail test has to recreate it. |
| 2 | A switch behind a gate | A defect (part of C1). | Desirable depth: only 3 of 1,050 caves have one, so puzzles are "trivially chainable". Wants more ("gate chains"). | Compatible. A switch behind another gate is fine when a solvable opening order exists, and a softlock when none does. The same solvability check serves both: it is the guardrail for BUG-1 and the enabler for gate chains. **Locked (L-3):** no switch may sit inside or behind any gate. That rules out gate chains, and the same check becomes the non-entrapment guardrail. |
| 3 | Movement momentum | `instantlyChangeDirection: true` overwrites the velocity direction on any stick tilt, so inertia only exists after letting go. "Kills physical weight." | "Constant-force movement carries you through dark turns. Rich, unmeasured on touch." | Gemini's description of the code is right (re-checked: `Player.applyDirectionalForce` sets the velocity to the steering direction at the current speed on every step while the flag is on). Whether that is a problem is a feel decision. It is already a config flag, **Decided (O-3):** touch keeps the instant change unless playtesting says otherwise, and gamepad and mouse get selectable schemes (FEEL-5) so the feel is settled by play. |
| 4 | Lights as meshes | Do it [P2]: sample the gradient on the existing fan mesh, drop the sprite and both stencil passes. Est. 1.5 to 2.5 ms GPU. | Closed: `docs/performance.md` lists `PIXI.Mesh` lights (T12) as no-go; measure the mask cost first. | `docs/performance.md:110` says "reopen only with new readings". T12 was rejected because it would only cut CPU and the iPad is not CPU-bound. Gemini's argument is different (GPU fill and draw calls), which is a fair reason to look again, but it comes with no reading. **Measure first** (Lights toggle and draw count at Depth 6), then decide. **Decided (owner, 2026-12-09):** reopen only if that reading shows the cost. |
| 5 | The bloom/CRT post chain | 1 to 2 ms available [P3]: the per-pixel `highp sin()` noise is expensive on the A10; replace with a noise texture and inline the Kawase blur. | "Already tight, don't chase": one combine shader, half-resolution blur. | Unmeasured either way. `docs/performance.md` already lists "Bloom OFF / CRT OFF on the shipped half-resolution build" as a missing reading, and the `?debug` toggles exist. Take that reading: if CRT off saves about 1 ms or more, P3 is live. Note that `configInvariants.test.ts` pins CRT noise, so a change needs the guardrail updated on purpose. |
| 6 | Chromatic aberration | Add a ±1 px R/B split in a thin band behind the pulse wavefront, and a ±1.5 px split near screen edges during a sting or a gutter dip. | Avoid chromatic aberration across the whole frame. | The band-limited split behind the wavefront does not conflict. The sting/gutter edge split is the contested one: it is confined to the edges and brief, but it does touch the whole frame's shader path. Prototype it behind a `?debug` toggle and judge by eye. **Decided (owner, 2026-12-09):** prototype and judge. |
| 7 | Gating and unlocks | Keep rewards cosmetic. Proposes an "Abyssal Rift" exit that unlocks a sonar or skin cosmetic milestone. | "Gating anything. CLAUDE.md already forbids it." Skins should never be gated. | **Claude misread the rule.** The CLAUDE.md line "never gate unlocks" is shorthand for `docs/gameplay-systems.md:137`: "never add shake to gate unlocks". It is about screen shake, not about locking content. Nothing in the project rules forbids unlocks. Both audits do agree that power (speed, LIDAR cooldown, health) must never be gated. **Decided (O-2):** nothing customizable is gated behind gameplay, so the Rift exit's cosmetic unlock is out. |
| 8 | Physics in tests | Enable headless Planck in Vitest [AGENT-3]: it is deterministic pure JS, and `Player` and `CollisionDispatcher` have no tests because of the ban. | Extract pure helpers and test those. | The project rule is explicit (CLAUDE.md Tests: "no ... Planck stepping"). Pure extraction fits the rule and covers the input bugs. It does not cover contact-level bugs (BUG-8, BUG-9), which is Gemini's point. **Decided (owner, 2026-12-09):** pure extraction now, and a separate small physics-contact suite only if contact bugs keep slipping through. The CLAUDE.md rule stays. |
| 9 | Health display | The light is the health. Zero HUD is the identity. | Add three small notches on the light's own ring. | Mild. The notches are in-world, not a HUD bar, but they are still a counter. **Locked (L-2):** prototype them behind a toggle and judge readability on a tablet. |
| 10 | Service worker risk | Not raised. | The findings table says lazy loading was not checked; the working notes say it was, and there is none. | Re-checked: no dynamic `import()` anywhere in `src/`. The risk is a stale session, not broken chunks (RISK-5). |
| 11 | Sentry pickup feedback | Sentry pickups have zero feedback; proposes an inward "implosion" because outward bursts washed out in playtesting. | "Positive feedback may be thin"; not verified. | `docs/gameplay-systems.md:117` records the history: "Sentry pickups deliberately have no juice: it was invisible in playtesting." Gemini's inward pull plus a rising pitch is the proposal that takes that earlier result into account. |
| 12 | First three tickets | Touch/controller overhaul, then solvability plus RNG fork, then a GPU pass. | Reconnect-edge fix, then the wavefront ripple, then the reachability guardrail. | Only the solvability guardrail is in both. Section 8.6 gives a combined recommendation and keeps both original lists. |

### 1.3 Findings both audits made independently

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

---

## 2. Baseline: what is solid

**Build health (Claude, measured).** `npm run check` passes on `f7c8014`: tsc 0 errors, 841 tests pass and 3 are skipped, knip is clean, the build succeeds (33 precache entries, 2041 KiB).

**Strong seams (both).** Keep these as they are.

| Seam | Modules | Why it works | Source |
|---|---|---|---|
| Pure algorithmic core | `GameFlow`, `FixedStepClock`, `CaveContourUtils`, `SpatialGrid`, `LidarScan`, `LidarCoverage`, `LightPolygon`, `NavGrid`, `StalkerBrain`, `DebugReadout` | Deterministic inputs and outputs, zero-allocation hot paths, a Node test suite of about 3 s with no PIXI mocks. | Both |
| Symmetric level lifecycle | `LevelLifecycle`, `AnimationSlot`, `LeakCheck` | Forward attach, reverse detach, and promise-settling animation cancellation prevent orphaned PIXI, GSAP and Planck state across level swaps. | Gemini |
| Contact routing and input intent | `ContactRouting`, `ActionMapping`, `MenuNav`, `MenuPad` | Raw device polling is separate from game and menu intent. Symmetric mask checks catch missing physics pairs at test time. Entity factories and contact routing are table-driven and tested. | Both |
| Deferred physics destruction | `PhysicsManager` | Correct against Planck's rule about destroying bodies inside a step. | Claude |
| Flow and clock | `GameFlow`, `FixedStepClock` | Refusals are centralized; a restart re-arms the same cave. | Claude |
| On-device debug discipline | `DebugOverlay` | Buttons only, zero cost without `?debug`. | Gemini |
| Agent documentation | CLAUDE.md "Extending" recipes, the seeded-RNG-order warning, `docRefs.test.ts` | Precise recipes; the RNG warning prevents silent cave changes; stale backticked symbols fail a test. | Claude |

**Checked and found fine (Claude).** Do not spend time here.

- Audio: each SFX is a cached `Howl` built once per name; music is streamed.
- Particles: pooled `ParticleContainer`s, a capped pool, recycled bursts. The per-particle tint path does not allocate (`ColorUtils` is allocation-free). All particle textures come from one spritesheet.
- Sentry map reveal: two static strokes with GSAP-driven alpha, not per-frame geometry (but see BUG-6 for two defects inside it).
- `Light.ts` is sound apart from the small allocation notes in PERF-8.

**Closed performance decisions.** Per `docs/performance.md`, reopen only with new readings: DPR 1, filter resolution 1, lightmap at 1.0x (no half-res lightmap), four Kawase bloom passes (fewer rejected on looks), hard bloom threshold, particle-count tuning, and `PIXI.Mesh` lights (T12; see contradiction 4).

**Measurement constraint (Claude).** Safari does not expose GPU timer queries to web pages. Measure with frame time and the existing `?debug` A/B toggles.

---

## 3. Architecture and structural health

Gemini frames the overall problem as three kinds of accumulated "AI-agent inertia": checklist-driven shotgun surgery instead of compositional boundaries; guardrails that police syntax and names while missing gameplay invariants; and unclaimed GPU/CPU headroom on the iPad. Claude's framing is narrower: the structure is healthy, with a half-finished migration and a duplicated LIDAR path.

| ID | Sev | Area and files | Issue | Source / evidence |
|---|---|---|---|---|
| ARCH-1 | High | **Special surfaces vs the `TileKind` recipe.** `utils/TileKind.ts`, `utils/CaveContourUtils.ts:47-166`, `utils/PhysicsUtils.ts:78-87`, `core/StageLayers.ts:265-291` | CLAUDE.md says a special surface is "a `TileKind` value and its `isSolid()` answer". Gemini argues that breaks for real surfaces. **Wall surfaces** (bouncy crystal, LIDAR-absorbing moss, destructible rock): `buildCaveContours` merges collinear edges and discards the source tile and its kind, and `createChainsBodyFromLoops` makes one Planck fixture with uniform restitution per closed loop, so physics, lighting and LIDAR cannot tell which tile a wall segment came from. **Floor surfaces** (ice, mud, light drain, boost, silent floor): there is no floor render layer (the floor is empty black under the lights), no per-step tile query in `Player.fixedUpdate`, and `NavGrid` is an unweighted BFS with no traversal costs. | Gemini [ARCH-1] / Code, not re-checked |
| ARCH-2 | High | **Trail and sonar are coupled to render objects.** `entities/Player.ts:342-348`, `particles/ParticleEffect.ts`, `lidar/LidarScan.ts`, `lidar/LidarManager.ts:189-257` | (a) **Trail:** a Sentry pickup mutates `particleEffect.template.maxAge` directly in `Player.onPickup`, and trail points exist only as pixel-space particle views. Any trail power needs a pure, physics-stepped `TrailHistory` ring buffer in meters, never gameplay queries against visual particles. (b) **Sonar (#118):** `LidarScan`, `LidarPulse`, `EdgeGlowSegment` and `LidarManager` import the static `LidarConfig` instead of taking a style preset. (c) **Two glow modes:** setting `glowDuration > 0` ("wall cling") bypasses `LidarCoverage` and `GlowChunkPacker` and falls back to the per-frame full re-stroke path that previously dropped mobile to 31 fps. Claude raises the same split as two code paths that must be kept in sync and that double what an agent has to reason about. | (a)(b) Gemini [ARCH-2]; (c) Both / Code |
| ARCH-3 | Med-High | **Mixed anchors.** `entities/BaseEntity.ts:140-160`, `entities/Player.ts:305-307`, `light/Light.ts:90-99`, `entities/Stalker.ts:75-85` | Physics bodies, lights, the Stalker halo and particles are center-anchored. `BaseEntity.buildSprite` leaves entity sprites top-left anchored, so every sync needs `(pose - radius) * PPM`. Callers in `World`, `CameraManager` and `WorldDebugProbe` then treat `player.sprite.x/y` as the center (this is BUG-2). Also `Player.update` and `Sentry.update` assign `sprite.rotation = pose.angle` on a top-left-anchored sprite: harmless only because friction is 0 today; any surface with friction would swing the sprite around its corner. Note that CLAUDE.md documents top-left sprites as the convention ("Bodies are centered, sprites top-left"), so changing it means updating that gotcha too. **Decided (owner, 2026-12-09):** make the convention change now, in plan item 1.2, and update the gotcha in the same change. | Gemini [ARCH-3] / Code, re-checked for Player, World, CameraManager |
| ARCH-4 | Med | **One-sprite `BaseEntity` and hardcoded `LevelSkeleton` arrays.** `entities/BaseEntity.ts:40-95`, `entities/Stalker.ts:75-85`, `level/LevelSkeleton.ts:4-11` | `BaseEntity` assumes one sprite, at most one body, one light and one particle effect. The first new enemy (`Stalker`) already worked around it: it inserts its halo with `parent.addChildAt(...)` and overrides `destroy` / `gentlyDestroy` by hand. Multi-part enemies, direction indicators and stateful hazards will fight the base class. `LevelSkeleton` hardcodes one named array per entity type instead of generic typed spawn lists. | Gemini [ARCH-4] / Code, not re-checked |
| ARCH-5 | Med | **Half-finished singleton migration.** `entities/BaseEntity.ts` constructor, `core/CollisionDispatcher.ts` (about 8 calls), `level/Level.ts:358-374` | `LevelContext.services` was introduced to replace `.instance`, then stalled. Inside `Level.ts`, `killStalker` uses `this.services.particles` and, 11 lines later, `spawnGateDissolve` calls `ParticleEffectManager.instance`. Entities cannot be built in a test without the singletons. Claude found no guardrail enforcing CLAUDE.md's rule "no new `.instance` call under `entities/`". | Both [ARCH-5] / Code (dispatcher calls re-checked) |
| ARCH-6 | Med | **`SkinManager` owns campaign progress.** `core/SkinManager.ts:5-81` | A cosmetics singleton stores `levelsCompleted` and `lastSeed`. Split a `SaveProgress` out of it. | Gemini [ARCH-5] / Code, re-checked |
| ARCH-7 | Med | **Player health lives in `Light.options.baseRadius`.** `entities/Player.ts:258-270`, `light/Light.ts:131-138` | Works while only torches, stings and the linear fade exist. It will collide with any temporary radius modifier (darkness zones, flares, spending light on a power). Canonical health should be a pure `PlayerHealth` state on `Player` that drives the light's target radius. CLAUDE.md currently documents the light radius as the health, so this is a deliberate design being questioned, not an accident. | Gemini [ARCH-6] / Code |
| ARCH-8 | Med | **`World.ts` coordinator size.** `core/World.ts` (683 lines) | `World` holds about 30 fields and wires 15+ subsystems. Extracting a `CaveSession` (current `Level`, `Player`, cave depth, cave summary, `checkLightOut`, `onStalkersCleared`) would reduce it to a loop and lifecycle shell. Claude's read of the same file: "well structured". | Gemini / Judgment |
| ARCH-9 | Low | `core/World.ts` `updateFromInput` | The early return skips `inputManager.update()` when there is no player. Practically unreachable. | Claude / Code |
| ARCH-10 | Low | `light/LightManager.ts` `getAllLights()` | `Array.from` every frame. Allocation churn, not a correctness problem (see PERF-8). | Claude / Code |

---

## 4. AI-agent maintainability

Claude Code writes about 95% of changes, so the goal is blast-radius isolation, readable failure diffs and truthful local context.

| ID | Issue | Where | Why it slows or trips an agent, and the fix | Source / evidence |
|---|---|---|---|---|
| AGENT-1 | **One RNG stream, opaque golden hashes** | `level/LevelBlueprint.ts:44-66`, `testing/blueprintGolden.test.ts:43-79` | One `RandomGenerator` feeds map, spawn, exits, switches, colours, torches, Sentries and Stalkers. Touching any draw shifts everything downstream and breaks inline SHA-256 pins. From a hash diff an agent cannot tell a real placement break from a one-draw shift, which creates pressure to run `vitest run -u` blindly. **Fix:** fork a deterministic sub-generator per pass (`${seed}/map`, `${seed}/exits`, `${seed}/surfaces`, ...); `Level.ts:165` already does this for Stalkers. **Cost to weigh:** the fork itself changes every cave once, so all golden pins move and `OG_SEED` needs re-verifying (CLAUDE.md gotcha). **Decided (owner, 2026-12-09):** fork in the same change as the sanctuary redesign (plan item 1.11), so caves are regenerated once. | Gemini / Code |
| AGENT-2 | **12-file ripple to add one entity** | CLAUDE.md "Add an entity", `level/EntitySpawn.ts`, `level/EntityFactories.ts`, `config/EntitiesConfig.ts` | The checklist has about 12 touchpoints, and an agent spends context hopping between them. Consolidating a definition (preset, spawn descriptor, factory, ASCII char) into one registry module per entity would cut the edit surface by more than 60% (Gemini's estimate). Claude rates the same recipe as "precise": the checklist is accurate, the cost is its length. | Gemini / Judgment |
| AGENT-3 | **No physics-level tests** | CLAUDE.md Tests, `core/CollisionDispatcher.ts`, `entities/Player.ts` | Gemini: banning PIXI and DOM in Vitest is right, banning Planck is inertia; it is deterministic pure JS and steps in under 2 ms in Node. `Player` and `CollisionDispatcher` have zero tests, which is where BUG-2, BUG-3, BUG-8 and BUG-9 hid. See contradiction 8: decided as pure extraction for now. | Gemini / Judgment |
| AGENT-4 | **Doc drift that passes `docRefs.test.ts`** | `testing/docRefs.test.ts` and several docs and comments | The test checks that backticked symbols exist, not that the prose is true. Stale claims Gemini lists: (1) `docs/performance.md:46` and `LightRenderPipeline.ts:187` say culled `DynamicLight`s expose stale polygons through `getPolygon()`, but `Light.ts:314` sets `polygonCount = 0` (code side re-checked). (2) The `BloomCrtFilter.setBlurResolution` docstring tells callers to pass `pixelSize = downscale` and one fewer kernel pass, the configuration `FiltersConfig.ts:37-44` rejects as boxy. (3) `CameraConfig.ts:2` documents `lerpFactor: 1.5` as "0 = slow, 1 = instant", but `CameraManager.ts:194` uses it as a per-second rate (re-checked). (4) `docs/gameplay-systems.md:24` still shows `T A S K counts`; the Anti entity (`A`) was removed (doc side re-checked). (5) `StageLayers.ts:14-15` still describes Hardcore's mask as a `Graphics` polygon mask. (6) `README.md:19` calls Sentries "bouncing enemies"; they are harmless collectibles (re-checked). Claude did not finish its README comparison and made no drift claims, so this row is Gemini's alone. | Gemini / Code, partly re-checked |
| AGENT-5 | **Guardrails match patterns, not invariants** | `testing/architecture.test.ts:128-183`, `testing/sourceGraph.ts` | Both audits: the guardrails catch the patterns they name and nothing else, so each new rule needs a new regex (Claude). Gemini's example: the "no GSAP on a `Light`" check matches variable names like `light`, `lights` or `somethingLight`, so it misses `const l = player.light` and would flag a DOM element named `rimLight`. Meanwhile the gameplay invariant that matters most, cave solvability, has no guardrail (BUG-1). | Both / Code |
| AGENT-6 | **Dead presets escape knip** | `config/ParticleEffectsConfig.ts:208-274`, `config/SpritesheetConfig.ts:11` | Preview-only presets (`Explosion`, `BlueFlame`, the `ring` frame) are not flagged and can mislead an agent about which effects the game uses. | Gemini / Code, not re-checked |
| AGENT-7 | **Stick snap-back logic has no tests** | `input/InputManager.ts` | An agent editing it has no safety net. Extract it as a pure helper (see RISK-1). | Claude / Code |

---

## 5. Bugs and risks

### 5.1 Confirmed in code

"Confirmed" here means the mechanism is in the source. None of these has been reproduced on a device in either audit.

| ID | Sev | Where | Bug and repro | Source / evidence |
|---|---|---|---|---|
| BUG-1 | Med (Gemini: Critical; Claude: Low) | `level/LevelBlueprint.ts:200-334` (`createExitGroups`), `utils/MapUtils.ts:207-280`, `level/PracticeRooms.test.ts:61-66` | **No switch-reachability check.** Connectivity is enforced before placement, often through one 3-tile tunnel. `setupGatedAreaAroundExit` then seals a 5x5 or 7x7 ring of gate bodies around each exit, which can plug a tunnel wall to wall. The switch is then placed by Euclidean distance and "not inside a gated area" only; nothing checks a path from spawn with closed gates blocked. Gemini's failure cases: the exit lands on a bridge corridor with spawn on one side and the switch on the other; in multi-exit caves, exit 1 blocks switch 2 while exit 2 blocks switch 1; and on the unconstrained fallback (`:271`) the spawn point is not excluded from landing inside the gate cage. `PracticeRooms.test.ts` calls `reachableFrom(map, spawn)` on a map where gate tiles are open, so it cannot catch this either (re-checked). **What the probe found (Claude, measured):** 0 of 1,050 caves with no reachable exit once gates open in order. 3 caves start with a switch behind a gate (depth 5 x1, depth 7 x2). Placement falls back to unconstrained, with a `console.warn`, in 12/150 caves at depth 5, 17/150 at depth 6 and 13/150 at depth 7 (about 8 to 11%), quietly dropping the distance rules. **Fix (both):** a solvability check with gates treated as walls, as a fixed-seed test across depths 1 to 7, and optionally as a runtime validation in the blueprint. The Gemini merge adds a caution: the probe's zero is helped by depths 3 to 6 spawning 2 to 3 exits, so moving to one exit (L-3) makes strict validation mandatory, not optional. | Both [C1] / Probe measured; mechanism re-checked |
| BUG-2 | High | `core/World.ts:631-635`, `entities/Player.ts:157-177`, `core/CameraManager.ts:185-250`, `core/WorldDebugProbe.ts:35-40` | **The pointer stop-zone is centered on the sprite's corner, not the ball.** `World.updateFromInput` takes the player's screen position from `sprite.x/y`, which is the top-left corner. `handleAttractorMove` stops the ball when the pointer is within `8 px x scale` of that point, while the steering force is computed from the body's true center. The corner is `0.48 m x 16 = 7.68 px` away on each axis, about 10.9 px diagonally, so the stop-zone does not contain the ball's center. **Repro:** hold the mouse or a finger dead-center on the orb; instead of stopping, it keeps being steered and jitters, unless the pointer is over its top-left corner. The same offset shifts camera centering by 7.68 px x scale and skews `?debug` tile coordinates. **Fix (owner, 2026-12-09):** re-anchor all sprites to the center (ARCH-3), which removes the corner offset at its source. | Gemini [C2] / Code, re-checked |
| BUG-3 | High | `input/InputManager.ts:178-231`, `entities/Player.ts:120-141` | **Touch: each tap of a double-tap steers the ball.** Every `touchstart` sets `pointer.isDown` at once. With `instantlyChangeDirection` on, each tap of a double-tap (the LIDAR gesture) yanks the ball's direction toward the finger for the few frames it touches the glass, or zeroes the velocity if the tap lands near the orb. One finger reproduces it: coast, then double-tap away from the ball's path. **Withdrawn (O-1):** Gemini also listed "left thumb steers, right thumb double-taps, and both cancel" as a bug. Two-thumb play is not supported and will not be, and a second finger starting a pinch and suspending steering until all fingers lift is the documented design (`docs/rendering-and-input.md:41-43`). | Gemini [C3] / Code, re-checked |
| BUG-4 | Med-High | `input/InputManager.ts:124-128` | **Right-click sticks steering on.** `onMouseDown` never checks `e.button === 0`, and nothing handles `contextmenu`. **Repro:** right-click the canvas during play. The context menu swallows `mouseup` without a window blur, leaving `pointer.isDown` true and pulling the player toward the cursor until a left-click. | Gemini [C4] / Code, re-checked |
| BUG-5 | Med | `input/InputManager.ts` `pollGamepad` | **Gamepad reconnect reads held buttons as fresh presses.** On disconnect, `prevPadButtons` is reset to `[]`. On reconnect, `justPressed` is `down && !prev[i]`, so any held button fires. `MenuPad` re-arms on reconnect; the gameplay path does not, which diverges from the docs. **Repro:** in play, hold fire (button 0) or pause (9), unplug the pad, plug it back in while held: a spurious LIDAR pulse or pause toggle. **Fix:** move the edge logic into a pure helper and test it. | Claude / Code, re-checked; needs a device repro |
| BUG-6 | Med | `lidar/MapRevealLayer.ts:30-81` | **Map-reveal mask is a coarse polygon, and the flash geometry is retained.** Line 30 draws `circle(0, 0, 1)` at a 1 px radius and scales it up about 2,200x at Depth 6. PIXI 8 picks the segment count from the local radius, so the circle tessellates to roughly 8 sides with visibly flat facets when scaled. Also, after the flash fades to 0, the flash `Graphics` (about 5,850 stroked segments) stays attached, visible and at alpha 0 for the rest of the cave instead of being detached and cleared. | Gemini [C5] / Code; the `circle(0,0,1)` call re-checked, the facet count and retention not |
| BUG-7 | Med | `core/hud.css:48`, `core/intro.css:582-587` | **`color-mix()` has no fallback.** WebKit before 16.2 drops the whole declaration. On such a device, collected Sentry HUD pips never fill, the keyboard/gamepad focus ring has no outline, and active Modes switches lose their highlight. There are 15 uses in the CSS. This only bites if the test iPad is still on iPadOS 15 or early 16; a 7th-gen iPad can run later versions. Removing the pips (PLAY-11) removes the pip case; the focus ring and Modes highlight remain. | Gemini [C6] / Code, re-checked |
| BUG-8 | Med | `core/CollisionDispatcher.ts:53-101`, `core/GameFlow.ts:117-137` | **Contacts fire gameplay sounds and unlocks during transitions.** Physics keeps stepping through `deathPending`, `covering` and `revealing`. `stalkerTouch` checks `acceptsGameplayEvents()`, but `switchPressed`, `torchPickup`, `playerHitWall` and the SFX and destroy in `sentryPickup` have no phase guard. **Repro:** run out of light while coasting into a switch, torch or wall. Gates unlock noisily, or pickup and bump sounds play through the death silence. From the Gemini merge: `sentryPickup` counts on purpose during `revealing` (`GameFlow.acceptsPickups()`), so guard each handler with the matching check, not one blanket rule. | Gemini [C7] / Code, re-checked in the dispatcher; guards further down the call chain not traced |
| BUG-9 | Med | `core/World.ts:294`, `core/CollisionDispatcher.ts:87-94`, `ai/StalkerBrain.ts:221-250` | **A Stalker in continuous contact cannot sting twice.** `World` hooks only Planck's `begin-contact`. **Repro:** get stung once while pinned with the Stalker in a dead-end pocket so the fixtures never separate. When its retreat timer expires it hunts again and pushes against the player harmlessly, because `begin-contact` does not re-fire without a separation. **Fix:** a continuous-contact re-check in `fixedUpdate`. | Gemini [C8] / Code, the single hook re-checked |
| BUG-10 | Low-Med | `particleEffectPreviewer/ParticleEffectPreviewer.ts:51` | **The particle previewer binds a constant delta.** `ticker.add(this.update.bind(this, this.app.ticker.deltaMS))` freezes the boot-time value, so `/particles.html` runs 2 to 2.4x too fast on 120/144 Hz displays. Dev tool only. | Gemini [C9] / Code, re-checked |

### 5.2 Suspected

| ID | Sev | Where | Risk | How to check | Source |
|---|---|---|---|---|---|
| RISK-1 | Low | `input/InputManager.ts` `pollGamepad` | The stick snap-back check only runs when the magnitude is outside the deadzone, so the stick's history is not updated inside it. A later sample can be compared against a stale point. The function's own docstring says it "must be called once per poll with the raw (pre-deadzone) stick" (`InputManager.ts:311`), yet `pollGamepad` short-circuits it with `mag > dz && ...` (`:302`, re-checked). The Gemini merge lists this as a confirmed bug on that basis. | Extract `isStickSnapBack` as a pure helper and unit-test a return-through-deadzone sequence. | Claude |
| RISK-2 | Med | `core/LightRenderPipeline.ts:202` (`renderPlayerViewLights`) | In the Hardcore path, `container.addChild(mask, group, ...)` adds the player-view mask before its group. PIXI 8.9 only skips a mask in normal traversal after its first stencil push sets `includeInBuild` to false, which is why sprite-before-mask ordering works elsewhere. Here the mask may be drawn as a plain white fan for one frame when entering a Hardcore cave. **Raised in priority by L-1:** once Hardcore is the default, this path runs for every player. | Enter a Hardcore cave and step-capture the first frames on the iPad. | Claude |
| RISK-3 | Low-Med | `input/InputManager.ts:102-111`, `onTouchEnd` | `touchstart` and `touchend` do not call `preventDefault`. When the last finger lifts, the touch guards are already cleared, so a browser's compatibility `mousedown`/`mouseup` lands on the mouse handlers unguarded. Gemini's fix: unify on `PointerEvent` with `pointerId` tracking, which deletes half the state machine and also closes BUG-4. | Tap during play with `?debug` and watch for mouse-handler side effects. | Both [R1] |
| RISK-4 | Med | `audio/AudioManager.ts:235-261`, `:370-383` | Touching the intro (which records a gesture) and then pressing Start on a gamepad calls `enableMusic()` and starts `html5` music inside an animation frame, outside a user activation. WebKit's autoplay policy often blocks that, leaving the music silent on iPadOS. | Tap a skin card, then start with the pad, on the iPad. | Gemini [R2] |
| RISK-5 | Low | `sw.ts` (`skipWaiting`, `clientsClaim`, auto update) | A new service worker can take over a page that is still running old code, which conflicts with the "keeps running until next launch" comment. There are no lazy imports, so the effect is a stale session, not chunk errors. Align the comment, or drop `clientsClaim`, before any dynamic import is introduced. | Deploy twice mid-session and watch what the open tab does. | Claude |
| RISK-6 | Low-Med | `entities/Stalker.ts:107-129`, `lidar/PulseFront.ts:34-39` | A pulse is spent on first contact with the Stalker's outer edge, then a zero-width ray is cast to its center. A Stalker half-exposed around a corner takes no damage if its center is just behind the corner. | Unit-test the disc-then-ray decision with a half-occluded target. | Gemini [R3] |
| RISK-7 | Low-Med | `particles/ParticleEffect.ts:253-259` | At 40 to 50 fps or during fast flicks, the emit loop spawns all due particles at the end-of-frame position instead of interpolating from the previous one, producing bright bloom knots and gaps in the trail. | Flick fast on a tablet running near 50 fps. | Gemini [R4] |

---

## 6. Performance: iPad 7th gen (A10, DPR 1)

**No item in this section has a device reading behind it.** Gemini's target framing: the iPad at 1080x684 needs about 3 ms to hold 60 fps (roughly 20 ms down to 16.6 ms), with anything beyond that available to spend on visual detail. Gemini says its findings explain both open mysteries in `docs/performance.md` (the roughly 4 ms saved by hiding the entity layer, and `render*` climbing to 7.4 ms with retained glows); those explanations are hypotheses until measured. Claude's position: the big wins are in mask and stroke counts, and each needs a draw-count or frame-time reading before work starts.

**Measurement protocol (from the Gemini merge).** Benchmark each GPU change on the iPad at Depth 6, fresh and again after 20 pulses, reading `?debug`'s frame p50 and p95, `render*`, `unacct**`, the draw count and the share of frames over 25 ms. Under L-1, take the readings with Hardcore on.

| ID | Item | Mechanism | Proposed fix | Est. gain (Gemini, unmeasured) | Measure first (Claude) | Source |
|---|---|---|---|---|---|---|
| PERF-1 | **Particles: no culling, one draw per effect, oversized texture** `particles/ParticleEffect.ts:140-317`, `particles/ParticleEffectManager.ts:179-183`, `public/assets/spritesheets/sprites.json` | (a) Each effect owns a `ParticleContainer`, so one unbatched draw and a dynamic buffer upload per active effect. At Depth 6 Gemini counts 29 entity containers (20 Sentries, 5 torches, 3 switches, the player; about 540 live particles), all updated and drawn even when about 75% of the cave is off-screen. Nothing culls them (re-checked: no `renderable` or in-view test in `particles/`). (b) `sprites.png` is 256x448, not power-of-two, and `circle_soft.png` is a 256x256 frame drawn at 2 to 12 px (atlas sizes re-checked). Gemini says there are no mipmaps and the heavy minification thrashes the texture cache on the PowerVR GPU. | Gemini: set `container.renderable = inView` (do not detach, so PIXI's draw list stays cached) and skip `update` for off-screen static emitters; pad the atlas to 256x512 with mipmaps, or add a 32x32 soft-circle frame for small particles; interpolate trail emission (RISK-7). Claude: a shared container per layer might cut about 25 draws at Depth 6. The two fixes are compatible: culling removes off-screen cost, sharing removes per-effect draws for what remains. Limit on sharing: each effect's `ParticleContainer` uses one texture (`docs/performance.md:34`, #106), so share one only among single-texture effects such as dust, and keep per-effect containers, culled, for distinct frames. Culling matters more once the 1.8 Hardcore zoom is the default (L-1), since more of the cave is off-screen. | 2.0 to 3.5 ms GPU, about 0.5 ms CPU | Draw count at Depth 6. `isRenderGroup` was already tried, so read `docs/perf-history.md` before retrying a container change. | Both [P1] |
| PERF-2 | **LIDAR glow strokes** `lidar/EdgeGlowSegment.ts:52-75`, `lidar/LidarManager.ts:217-230` | `EdgeGlowSegment.render` calls `gfx.stroke()` once per 0.16 m chord (re-checked). Claude counts 800 per chunk; Gemini counts about 8,800 retained entries after 15+ pulses. `GlowChunkPacker` packs by time, not space, so no chunk can be viewport-culled, and any batch rebuild walks thousands of items. In timed mode every active glow is re-stroked each frame (ARCH-2c). | Gemini: write revealed chords as 2 px quads into one preallocated, append-only `no-batch` `PIXI.Mesh` (or four spatial quadrant meshes); `render*` then stays flat regardless of segment count, and a `birthTime` vertex attribute would give GPU-faded "wall cling" for #118 at no CPU cost. Claude: bake sealed chunks to a texture once. Either removes the per-segment batch items; the mesh also serves #118. | 4.0 to 5.5 ms of `render*` late in a cave; the mesh itself about 0.05 ms at any segment count | Stroke count per frame during a busy pulse in timed mode. If timed mode ships, this is the top cost. | Both [P4] |
| PERF-3 | **Lights: sprite plus stencil mask** `light/Light.ts:90-170`, `core/LightRenderPipeline.ts:274-316` | Each light is a sprite clipped by a stencil mask that is a `no-batch` fan mesh. PIXI 8.9's stencil path replays the mask's draw instructions on pop, so each light costs three draws: stencil-push fan, the full `2R x 2R` sprite quad, stencil-pop fan. For about 16 on-screen lights that is the 56 draw calls the Lights-off reading in `docs/perf-history.md` removed. Gemini adds that the sprite quad wastes fill where walls clip a 10 m torch in a 2 m hall. | Gemini: sample the radial gradient directly on the fan mesh (`uv = 0.5 + localPos / (2 x radiusPx)`) with tint and alpha, and delete the sprite and stencil masking for normal lights: one draw per light instead of three, no stencil attachment on the lightmap. Gemini argues this is not the rejected T12, because #93 already builds the exact fan mesh each frame. The Gemini merge adds one limit: the player-view mask in `renderPlayerViewLights` stays, because the default view still has to be clipped once Hardcore is the default (L-1). It also estimates 3 to 5 times less fill where walls clip a large light. | 1.5 to 2.5 ms GPU, 35 to 40 fewer draws | Count draws at Depth 6 with `?debug` and A/B the Lights toggle. This reopens a closed decision; see contradiction 4. | Both [P2] |
| PERF-4 | **`BloomCrtFilter` combine cost** `core/BloomCrtFilter.ts:69-174`, `:308-323` | The combine fragment runs `precision highp float` and a `sin()`-based hash on every pixel, about 738k pixels a frame (shader re-checked). Gemini says high-argument `highp sin()` is slow on PowerVR. The vignette and curvature math runs even when both are 0, which is 4 of 5 skins. Line 159, `finalColor += vec4(n, n, n, finalColor.a)`, adds the alpha to itself as well as the noise to the colour (line re-checked; Gemini calls it an inherited alpha bug). `KawaseBlurFilter` is the only import from `pixi-filters` in the repo (re-checked). | Replace `rand()` with a 128x128 single-channel noise texture shifted per frame, with the colour math at `mediump`; skip vignette and curvature when 0; fix the alpha add; inline the 25-line Kawase shader to ping-pong directly between the two bloom targets, which saves a third pooled render target, and drop the `pixi-filters` dependency. | 1.0 to 2.0 ms GPU | Take the Bloom off / CRT off reading on the shipped build. Claude rates this chain as already tight; see contradiction 5. | Gemini [P3] |
| PERF-5 | **Lightmap blend, wall overdraw, map-reveal cleanup** `core/StageLayers.ts:72-76`, `level/CaveWallRenderer.ts:19-39`, `lidar/MapRevealLayer.ts:70-74` | The lightmap sprite is the first child drawn onto a freshly cleared target yet uses additive blending, forcing blend state across the full frame before the walls paint opaque black over 55 to 70% of the same pixels. `CaveWallRenderer` submits the whole 96 m cave (about 18k triangles) unculled every frame. The map-reveal flash geometry is never cleared (BUG-6). | Normal blend for the first draw; cull or chunk the wall geometry; detach and clear the flash after the wave. | 0.5 to 1.0 ms GPU | Layer toggles in `?debug`. | Gemini [P5] |
| PERF-6 | **Hardcore rebuilds child lists every frame** `core/LightRenderPipeline.ts:145-146, 176` | The Hardcore path empties and rebuilds the lightmap's child lists each frame (`attachedLights.length = 0`, `removeChildren()`; re-checked). That is garbage-collection churn on a low-RAM device, and may cost more than the docs suggest. | Keep the group attached and update only when the light set changes, as normal play already does (`syncAttachedLights`). | Not estimated | Frame-time spikes in Hardcore. **Raised in priority by L-1:** this becomes the default render path. | Claude |
| PERF-7 | **`DynamicLight.update` rebuilds its polygon every frame** `light/Light.ts` | Rebuilt while in view even when position and radius have not changed. | Skip when unchanged. | Not estimated | The Lights toggle. | Claude |
| PERF-8 | **Per-frame allocations** `light/LightManager.ts`, `light/Light.ts` | `getAllLights()` allocates an array per frame; `getPosition()` copies on every call and is called several times per light per frame. | Reuse or return views. | Small | Heap timeline on the device. | Claude |

**Already tight, so do not chase (Claude):** bloom and CRT are one combine shader; Kawase runs at half resolution; `LightFalloffFilter` is clipped to the light's box by `clipToLight`; the lightmap resize is debounced. PERF-4 is Gemini disagreeing with the first of these.

---

## 7. What *Echoes* is

### 7.1 The emotional loop

The two audits describe the same loop in different words.

- **Claude:** *see, hear, remember, return.* Your light shows only what is close. LIDAR pulses are how you hear the cave, and the glow they leave is how you remember it. Dread of the dark is balanced by growing trust in your own senses.
- **Gemini:** "tactile sensory cartography", a game about painting memory onto pitch darkness, as a four-beat breath:
  1. **Hush and blindness.** Dropping into a pure black void where your own warmth is a small, slowly burning candle (`LightHealth`).
  2. **The ping (agency vs exposure).** Firing a pulse turns unseen stone into lasting neon line art, knowing that looking is also a dinner bell (`StalkerConfig.senses.hearRange`).
  3. **Reading negative space.** Inferring chambers, corners and danger from thin luminous contours floating in black.
  4. **Release and reflection.** Gliding through an opened gate into a quiet pause (the aphorism cards, silence on light-out, the forgiving same-cave restart) before descending.

Combined: sense, risk the pulse, read the dark, remember, return. Gemini adds the point that the pulse is a risk as well as a sense, which Claude's version leaves implicit.

### 7.2 Signature mechanics

| Mechanic | Description | Source |
|---|---|---|
| Light is health | Your radius is your life. Stings shrink it, the third puts it out, torches restore it. Failure is a dimmer room, not a death screen. Guttering below 2 m replaces a red screen vignette. | Both |
| LIDAR is memory and weapon | The pulse reveals space and the same pulse hurts Stalkers. Seeing and remembering are one act. It also alerts Stalkers within 20 m. | Both |
| "First colour wins" | `LidarCoverage` keeps the first colour, so a mapped cave is a personal record of where you stood when you found each wall. | Gemini |
| Same cave, again | A light-out rebuilds the identical seed, so failure teaches the cave and retry becomes mastery. | Both |
| Literary voice | The aphorism cards are the game's written voice and a strong identity lever. | Both |

### 7.3 Aesthetic grammar

Both describe disciplined, in-world restraint:

- Near-black as the default and light as the only colour (Claude). Gemini's specifics: true `#000000`, a hard bloom threshold of 0.5, very low noise (0.087) so black stays black.
- Gradient glow instead of flat shapes; bloom and CRT as the tactile surface (Claude).
- No HUD clutter: the light is the health (Gemini).
- Only negative hits shake, and effects that do not read get deleted (Gemini; guarded in `architecture.test.ts`).
- Quiet music, and skins as a palette choice (Claude).

### 7.4 What is out of tune with that identity

| # | Issue | Detail | Source / evidence |
|---|---|---|---|
| 1 | **Stalkers and unlit gates are visible in the dark in normal play** | `MaskingSystem` only runs in Hardcore. In normal play the "dark hunter with no light" and its 3.6 m crimson halo are visible across unlit rooms and through rock. Gemini: this removes the ambush tension for every default-mode player. Re-checked: the filter is Hardcore-only, and `docs/gameplay-systems.md:82` says the halo is masked "with the body" in Hardcore. This is the documented design of the two modes, so it is a design question, not a bug. Claude's related note: the Hardcore reveal-on-clear is "probably your best moment, hidden behind a mode". Both are saying the strongest version of the game sits behind the Hardcore toggle. **Resolved (L-1):** Hardcore becomes the default experience, so dark entities are hidden outside the light for every player. | Gemini / Code, re-checked; severity is judgment |
| 2 | **The LIDAR rainbow clashes with skins and entity colours** | `LidarConfig.colorGradient` (orange, lime, mint, blue) paints caves in the hues reserved for torch gold, exit green/aqua and switch/gate blue. That breaks the ΔE ≥ 30 colour-coding rule enforced on skins (`configInvariants.test.ts:174-224`) and clashes with palettes like Ghost and Retro Neon. | Gemini / Code, not re-checked |
| 3 | **Square gate cages in rounded caves** | Cave walls are carefully rounded (`CaveContourUtils`), but `createExitGroups` stamps rigid hollow squares of 1x1 gate boxes that clip into curved stone, and that ring is also the mechanism behind BUG-1. **Resolved (L-3):** organic gate shapes around one exit sanctuary (section 8.7). | Gemini / Judgment |
| 4 | **One difficulty curve for two audiences** | Depth 1 is wonder; Depth 2+ immediately adds Stalker predation and a 140 s burn clock, with no calm option in the Modes drawer, and touch steering has its own defects (BUG-2, BUG-3). One curve is serving an 8-year-old on an iPad and an adult on a controller. **Resolved (L-1):** Wander Mode is the pressure-free option. | Gemini / Judgment |
| 5 | **Light-out card tone for ages 8 to 13** | The light-out card draws from `negative-aphorisms.txt`. The lines may be too bleak for your daughters. Read them through once, and consider a gentler set for younger players. **Decided (owner, 2026-12-09):** Wander Mode draws from a separate, gentler set; default play keeps the current lines. | Claude / Judgment (Claude says it is guessing at their reactions) |
| 6 | **Positive feedback may be thin** | Only negative hits shake, by design, so torches, exits and Sentry rewards have to earn their weight through light, particles and sound. Claude did not verify how strong those are. Gemini confirms the Sentry case: no pickup feedback (see contradiction 11). | Both |
| 7 | **Gate puzzles are shallow** | Gate-locked switches appear in only 3 of 1,050 caves, so most puzzles chain trivially with little backtracking. Gemini's related point: 2 to 3 identical exits at depths 3 to 6 make it three times easier to leave after one switch, leaving most of the cave untouched. **Resolved (L-3):** one exit behind K switches, so a deep cave has to be explored. | Both / Probe measured |
| 8 | **Hardcore's zoom** | Every Hardcore cave starts at zoom 1.8. It adds tension but may frustrate younger players. Keep it, and confirm the tone with them. This matters more under L-1, where the 1.8 start zoom becomes every player's default; **Decided (owner, 2026-12-09):** Wander Mode starts at the normal zoom (`defaultZoom` 1) instead of 1.8. | Claude / Judgment |
| 9 | **Skins and music are under-used as identity** | They are aesthetic levers that do not touch gameplay. | Claude / Judgment |

### 7.5 How the mechanics interact today

| Pairing | What happens | Verdict | Source |
|---|---|---|---|
| **Light x LIDAR** | Light reveals now; LIDAR remembers. | The best pairing in the game. Under-explained to new players. | Claude |
| **LIDAR x Stalker (x Hardcore)** | A pulse reveals terrain, alerts Stalkers within 20 m, stuns and damages those in line of sight, and on a kill paints a 6 m crimson map (the whole cave in Hardcore). You then run by memory of the glow. | Claude: "the signature panic moment". Gemini: "peak *Echoes*; every press is a risk/reward decision". | Both |
| **Hardcore x reveal-on-clear** | Killing a cave's last Stalker reveals it whole. | Probably the best moment in the game, hidden behind a mode. L-1 makes it the default experience. | Claude; L-1 |
| **Sting x knockback x shrink** | One hit shrinks your light and pushes you away. | Strong, if it reads clearly on a tablet. | Claude |
| **Light-as-health x low light x torches** | Healing sits in unlit space, so you go into the dark for it (Claude: "good tension trade"). Guttering below 2 m creates dread. But picking up a torch destroys its 10 m static light to add 2 m to yours (`CollisionDispatcher.ts:79-86`). | Gemini: a "bittersweet paradox"; healing plunges a lit chamber into darkness and erases a landmark. See JUICE-8 for the proposed ember. | Both |
| **Momentum x walls x input** | Claude: constant-force movement carries you through dark turns; rich, unmeasured on touch. Gemini: with `instantlyChangeDirection` on, any stick tilt overwrites the velocity direction, so on a controller you never feel momentum carve through curves or ricochet while holding the stick. | Settled by O-3: kept on touch, selectable schemes on gamepad and mouse (FEEL-5). | Both |
| **Switches x gates x exits** | Puzzles over space, but shallow. Multiple exits all lead to the same next depth. | Shallow, and multi-exit dilutes exploration. Replaced by L-3 (section 8.7). | Both; L-3 |
| **Sentries x trail x map reveal** | Claude: the reward is a longer trail; abstract, could carry more meaning. Gemini: Sentries are harmless collectibles with no pickup feedback that fill HUD pips and silently lengthen the trail (`Player.ts:342-348`); trail growth has no gameplay payoff; and their best emergent behaviour, Sentry Echoes (wandering passive sonar buoys), is off by default. "Three half-ideas rather than a living cave creature." | Under-leveraged and disconnected. O-4 changes the reveal rule and removes the pips (PLAY-10, PLAY-11). | Both |
| **Skins** | Cosmetic only. | Under-leveraged for kids' self-expression. | Claude |

**Richest emergent moments (Claude):** a pulse that wakes a Stalker in a lit corridor; the torch-versus-dark decision; a second run through the same seed where you already know the way.

**Under-leveraged (Claude):** memorising a cave is never named or rewarded. A visual hint that a cave is "known" would make the loop legible.

---

## 8. Juice, expansion and plan

### 8.1 Ground rules for visual work

- **No new full-screen passes** (both). Add to what already runs. A uniform inside the existing combine pass is nearly free; a new pass is not.
- **Budget (Gemini):** once the performance items free about 5 ms, reinvest under 0.6 ms of it.
- **Dark stays dark** (both). Keep backgrounds pure near-black. Do not lift shadows to look "nicer". No textured floors or grey fog-of-war.
- **Avoid (Claude):** extra blur passes, per-frame `RenderTexture` allocation, per-particle shaders, and large blend-mode sprites (fill rate). Whole-frame chromatic aberration is contested; see contradiction 6.

### 8.2 Juice catalogue

| ID | Item | Detail | Est. cost | Source |
|---|---|---|---|---|
| JUICE-1 | **Pulse wavefront ripple** | One uniform in `BloomCrtFilter`'s combine shader. Gemini's spec: `uniform vec4 uWavefront` holding centre UV, radius and strength; inside a thin 16 px band behind the expanding pulse (or a Stalker kill wave), warp the sample coordinate radially by 1.5 to 2 px and split R/B by ±1 px, so the pulse "ripples the lightmap and particles like sound through dark water". Claude's spec: sample offset only near the ring, behind a `?debug` toggle, then A/B frame time on the iPad. The signature "hear it" moment in both audits. | Gemini: under 0.15 ms. Claude: low ALU in a pass that already runs. | Both |
| JUICE-2 | **Light-out desaturate and crush** | A uniform tweened over about 0.4 s, no new pass. Makes failure feel deliberate, not punitive. | Low | Claude |
| JUICE-3 | **Iris transition** | A light-radius iris on cave change, through `TransitionDirector`. | Low | Claude |
| JUICE-4 | **Stalker presence in the noise** | CRT noise intensity rises with Stalker proximity, through an existing uniform. | None | Claude |
| JUICE-5 | **Sting / gutter chromatic split** | A one-float `uAberration` uniform during the 0.3 s sting stutter and low-light dips: ±1.5 px radial R/B separation near the screen edges. "Optical unease" with no HUD. Contested by Claude's avoid list. **Decided (owner, 2026-12-09):** prototype behind a `?debug` toggle and judge by eye on the iPad. | No extra pass | Gemini |
| JUICE-6 | **Luminance-weighted blue-noise grain** | The noise-texture swap from PERF-4, scaled by `smoothstep(0.02, 0.35, luma)` so pure black rock gets no static at all while lit gradients get warm analog grain. Gemini presents it as a saving of about 0.5 to 1 ms, not a cost. Touches the CRT-noise guardrail. | Negative (est.) | Gemini |
| JUICE-7 | **Skin-paired sonar palettes (#118)** | Pair each `SkinPreset` with its own three-stop tonal sonar gradient (near, mid, far), ΔE-checked against entity colours, keeping crimson for Stalkers. Examples: Cool Cyan (white-ice, cyan, deep indigo), Ember (pale amber, copper, warm slate), Ghost (silver, mist blue, charcoal-violet). Fixes out-of-tune item 2. Needs the `SonarStyle` threading from ARCH-2b. Add a **live preview**: selecting a skin card on the intro emits one soft pulse through the background cave in that skin's palette. | Low | Gemini |
| JUICE-8 | **Torches** | Two separate ideas. **Organic flicker (Claude):** per-torch noise on flicker and radius, tuned with GSAP on `light.tweenables`. **Kindled afterglow (Gemini):** on pickup, instead of deleting the torch's light, settle its already-computed `StaticLight` to a 2.2 m, 0.18-alpha warm ember, so collected torches stay as quiet "I've been here" breadcrumbs at no extra raycasts. The ember answers the torch paradox in section 7.5. | None to low | Both (different ideas) |
| JUICE-9 | **Dust in the light** | Claude: a few motes that spawn only inside the player's light polygon, in one shared container; fewer draw calls, cost confined to the visible area. Gemini: about 40 slow motes wrapped modulo the viewport, placed in the light-masked layer so they are invisible in the dark, drifting away from the player's velocity and the pulse wave; one `ParticleContainer`, one draw. | Low (about 0.3 ms with JUICE-11 and JUICE-12, Gemini est.) | Both |
| JUICE-10 | **Contour drips** | After a pulse, a brief glint at contour corners, reusing the timed glow path. (Mind ARCH-2c: the timed path is the slow one.) | Low | Claude |
| JUICE-11 | **Velocity squash and wall-skim sparks** | Center-anchor the player sprite and apply a restrained ±5% velocity stretch, plus a 4-mote tangential spark on `playBump` impacts. Depends on ARCH-3, which is now plan item 1.2. | Low | Gemini |
| JUICE-12 | **Sentry pickup implosion** | Pull 5 purple motes inward from 1.8 m into the orb over 0.22 s, and step a rising pentatonic interval per collected Sentry, leading into the map-reveal chime chord. Designed around the playtest result that outward bursts were washed out by the player's core. Once the pips are gone (PLAY-11), the rising pitch is the only progress cue toward the reveal. **Decided (owner, 2026-12-09):** the rising pitch is the progress cue, so it ships with the pip removal (plan item 1.9); the inward motes stay in 3.5. | Low | Gemini |
| JUICE-13 | **Depth-band tint** | Shift the light tint per depth band through the existing `tint` tweenable. Mood shifts with no new pass. | None | Claude |
| JUICE-14 | **"Creatures in the torchlight"** | Apply `LightFalloffFilter` in normal play only to dark, non-emissive entities (Stalker, unlit gates), sampling the full lightmap. Torches, Sentries, switches and exits stay visible (they sit in their own lights); a Stalker is invisible in dark corridors until its silhouette crosses a distant torch's pool or a Sentry's glow. Fixes out-of-tune item 1. This changes normal-mode difficulty, so pair it with the calm mode (PLAY-1). **Superseded by L-1:** with Hardcore as the default, the existing masking already hides dark entities, so this separate normal-mode filter is only needed if an unmasked mode is kept. The unmasked mode is kept as a Modes entry (owner, 2026-12-09), as today's normal play unchanged, so this filter is not scheduled; it remains an idea for that mode. | Low (clipped to dark entities, or one pass) | Gemini; superseded |
| JUICE-15 | **Diegetic health notches** | Three small notches on the light's own ring instead of numbers. Reads at a glance on a tablet. **Locked (L-2):** prototype three subtle perimeter notches or arcs for the 3-sting budget (`LightHealth`), behind a config or debug toggle, and evaluate tablet readability alongside the radius shrink and low-light guttering. | None | Claude; L-2 |
| JUICE-16 | **Luminous menu cursor** | The intro's virtual cursor becomes a small luminous point with an eased GSAP move and a soft tick. | None | Claude |
| JUICE-17 | **Haptics** | Gamepad vibration on pulse, sting and torch. Claude believes iPad Safari does not expose vibration, so this helps controller-on-desktop play and should be verified before anyone relies on it. | None | Claude |

### 8.3 Input feel

Touch is one finger only (O-1).

| ID | Item | Detail | Source |
|---|---|---|---|
| FEEL-1 | **Tap-versus-drag threshold** | A 60 ms / 8 px threshold so quick taps never start attractor steering, and double-tapping to ping never jerks a coasting ball. (Today a tap is judged only at release: `tapMaxDistancePx` 15, `doubleTapMaxIntervalMs` 300.) Fixes BUG-3. One finger. | Gemini |
| FEEL-2 | ~~Second thumb fires LIDAR~~ **Rejected (O-1)** | Gemini proposed that while one finger steers, a tap with a second finger fires the pulse, with pinch-zoom starting only once both fingers stay down. This is a two-thumb touch control and is out. Kept only so the rejection is on record. | Gemini; rejected by owner |
| FEEL-3 | **Turn-rate steering** | Replace the instant velocity snap with high-turn-rate angular steering (about 14 to 18 rad/s, plus a brief 120 ms wall-bounce blend): responsive from standstill, yet stick arcs feel weighty and ricochets carry. Not asked for by the owner. Parked (owner, 2026-12-09, confirming O-3); if wanted later it is a third scheme under FEEL-5. | Gemini |
| FEEL-4 | **Pointer event unification** | One `PointerEvent` path with `button === 0` and `pointerId` tracking. Closes BUG-4 and RISK-3. | Gemini |
| FEEL-5 | **Selectable control schemes for gamepad and mouse** | Two schemes, offered as an option so they can be compared by playing; players may simply prefer one. **Existing:** the stick or WASD pushes the ball that way and the velocity snaps to it; mouse hold pulls toward the cursor. **Thrust:** the stick sets orientation only and A applies impulse or force along it, so momentum carries and has to be managed. **Heading rule (owner):** the orb has no facing, so thrust needs a direction from the stick. If the stick is not engaged, A applies no force; thrust only happens while a direction is held. LIDAR has to leave A. **LIDAR bindings (owner):** on a controller only Y and RB fire it, and A is thrust; with the mouse, Space fires it. Today it is bound to A and RB plus Space (`ActionBindings.fireLidar`, buttons 0 and 5 and the space key, `input/ActionMapping.ts:44`), so the thrust scheme swaps A for Y (button 3 in the standard mapping) and the mouse side needs no change. **Y in both schemes (owner, 2026-12-09):** Y also fires LIDAR in the existing scheme (A, Y and RB there; Y and RB under thrust), so Y and RB fire it whichever scheme is on. **Card skip (owner):** A still skips cards under the thrust scheme. Today the skip is tied to the LIDAR and pause actions, so the thrust action has to be added to it; Y, RB and Start keep skipping through the existing rule. Menus use the separate `MenuPad` path and are unaffected. **Build notes (editor's inference, not owner direction):** the instant direction change is one global flag read twice in `Player` (lines 172 and 288), so it has to become per scheme and per device. On mouse, "cursor sets orientation, button thrusts" is mechanically today's hold-to-steer without the snap, so what the mouse scheme should be is left to the tuning toggles in FEEL-7. Under the heading rule, "not engaged" should mean inside the existing radial deadzone, so a resting stick never thrusts and the ball simply coasts; no heading cue or remembered heading is needed. A mouse cursor always supplies a direction except when it sits on the ball. It follows the CLAUDE.md "Add a player ability" recipe, and a persisted setting like `ModeSettings` is the cheapest switch for playtesting. Touch is not offered the thrust scheme. | Owner (O-3) |
| FEEL-6 | **Touch release inertia (playtest)** | Touch keeps `instantlyChangeDirection`. Playtest whether lifting the finger should leave the ball with its momentum. Today a release away from the ball lets it coast, and a release within `pointerReleaseStopDistance` of it stops it dead (`Player.handlePointerRelease`). | Owner (O-3) |
| FEEL-7 | **Mouse tuning toggles (enhancement, to do)** | A way to switch hold-to-steer and the direction snap on and off for the mouse while playing, to get a feel for how mouse steering should be tuned before its scheme is fixed. The natural home is the `?debug` overlay, which is the project's existing place for A/B buttons (it reads `DebugFlags`, and its defaults are frozen by `configInvariants.test.ts`, so normal play is unchanged). The snap is one global flag today (`Config.Movement.instantlyChangeDirection`, read at `Player.ts:172` and `:288`), so this needs a mouse-only override. **Hold-to-steer off (owner, 2026-12-09):** the ball always follows the cursor, with no button held. | Owner (O-3) |

### 8.4 Gameplay expansion

| ID | Idea | Detail | Effort | Source |
|---|---|---|---|---|
| PLAY-1 | **A calm mode** | One Modes entry (`ModeSettingsData` boolean plus one `Config.Intro.modes` row). Claude's "Gentle": more stings before fade-out, fewer Stalkers, softer card text. Gemini's "Wander (Calm)": no Stalkers and no passive light fade, a pressure-free exploration mode. These are two strengths of the same idea; the open choice is whether calm means *fewer* threats or *none*. It carries the gentler light-out card set (out-of-tune item 5, decided 2026-12-09). **Locked (L-1):** Wander Mode ("Free Play"), with no Stalkers and `lightFade: 0`, a gentler aphorism set (owner, 2026-12-09) and the normal start zoom of 1 instead of 1.8 (owner, 2026-12-09). It sits beside Hardcore, which becomes the default experience. | S to M | Both; L-1 |
| PLAY-2 | **Sentry Echoes on by default** | Turn the existing modifier on by default or fold it into core play, so distant purple sonar flashes make the cave feel alive. | S | Gemini |
| PLAY-3 | **Seed sharing** | `?seed=` already exists. A "cave of the day" shared within the family is a ritual; the zero-cost version is a copy-seed button. | S | Claude |
| PLAY-4 | **Deeper gates: one exit sanctuary, K switches (L-3)** | **Locked (L-3):** one organic exit sanctuary locked by K nested gates, each with its own switch (K = 1 at depths 1 to 2, 2 at depths 3 to 4, 3 at depth 5 and deeper), with a strict rule that no switch is ever inside or behind any gate. The full design is in section 8.7. It replaces the three earlier proposals. **Gate chains (Claude)**, switches placed behind other gates on purpose, are ruled out by the non-entrapment rule. **Rift exits (Gemini)**, a second guarded exit that skips a depth, are out because there is one exit; the cosmetic unlock was already out under O-2. **Choke-point seals (Gemini)**, 1 to 3 tile barriers across real choke points, survive as the "alcove throat archway" variant in 8.7. | M to L | Both; L-3 |
| PLAY-5 | **Hush** | Stalkers hear pulses. A creep modifier, or a rule that quiet play reduces what they hear, makes restraint a skill. The Gemini merge states the rule in both directions: slow, quiet movement shrinks what Stalkers hear, while fast wall impacts and frequent pings carry further. Prototype as a Modes entry; write a spec first. | M | Claude |
| PLAY-6 | **Echo Flare (trail power)** | One button (B / LB / Shift, or a tap on the orb) ignites the Sentry-lengthened trail backward like a fuse, lighting the path behind for 1.5 s and stunning any Stalker touching it, at the cost of the stored trail length (back to 0.5 s). Links Sentry collection, pathing and Stalker counterplay into one loop. Needs `TrailHistory` (ARCH-2a). Gemini cites this as issue #90; that issue has since been deleted on GitHub. | M | Gemini |
| PLAY-7 | **Acoustic and luminous surfaces** | **Moss / velvet stone (wall):** swallows LIDAR rays, leaving dark gaps in the contour map, and silences wall bumps. **Singing crystal (wall):** high bounce; when struck by the orb or a pulse it rings an 8 m secondary echo that maps nearby rock and lures Stalkers to the crystal, a natural decoy. **Mirror water (floor):** low-damping glide and +25% reflected light radius, but fast crossings send rings and ripples that Stalkers hear. Needs tile material IDs carried through contours (ARCH-1). Gemini cites this as issue #89, also deleted since. | L | Gemini |
| PLAY-8 | **Name and reward memory** | A visual hint that a cave is "known". The Gemini merge gives one concrete form: on a same-seed retry, a faint ember trace at the spot where the light last went out. | Not sized | Claude |
| PLAY-9 | **Nothing customizable is gated (rule, O-2)** | Skins and any other customization are chosen freely and never earned. This matches the code today: `SkinManager` has no lock logic. It also binds future work: skin-paired sonar (JUICE-7) and any new cosmetic ship unlocked. | S | Claude; made a rule by owner |
| PLAY-10 | **All Sentries for the map reveal** | The reveal fires only when every Sentry in the cave is caught. Today the target is a fraction: 3 of 7 at Depth 1, 4 of 12 at Depth 3, 7 of 20 at full size (`sentryTarget` in `config/ProcGenLevelsConfig.ts:104-109`; practice room 3 uses 3). The field is already clamped to the number that spawned, so the smallest change is to make the target the spawned count. To tune afterwards: catching 20 moving Sentries at full size is a far bigger ask than 7, so at depth the reveal becomes a late, completionist reward unless spawn counts come down. **Decided (owner, 2026-12-09):** lower the spawn counts so catching all of them stays reachable; the numbers are tuned in playtesting. The light budget note in `DepthScalingConfig` (Sentries are dynamic lights) gets easier, not harder. Trail growth per pickup (`Player.onPickup`) also then runs to the full count. | S | Owner (O-4) |
| PLAY-11 | **Remove the Sentry pips** | Delete the pip row from `HudOverlay` (the pips element, its fill tween and completion pulse) and its `hud.css` rules. In line with the zero-HUD identity both audits describe, and it removes the pip half of BUG-7. With every Sentry required and no counter, progress is read only from the world: the lengthening trail, and the rising pitch per pickup if JUICE-12 is built. | S | Owner (O-4) |
| PLAY-12 | **Depth on the pause screen only** | Remove the `DEPTH N` label from the in-game HUD (`HudOverlay.setLabel`) and show the depth on the pause screen, which is the title overlay opened by `Game.openTitle()`. The HUD is then only the Mute and Title buttons. The same label shows `PRACTICE n / 3` in practice rooms; it goes too (owner, 2026-12-09), and practice progress shows on the pause screen like the depth. Check whether the label appears in the OG screenshot and regenerate it if so. | S | Owner (O-4) |

PLAY-5 and PLAY-7 both make sound a system (what Stalkers hear). If both are built, design them together.

### 8.5 Directions to avoid

| Avoid | Why | Source |
|---|---|---|
| **Two-thumb touch controls** | Owner red line (O-1). Touch play is one finger. Report any such proposal to the owner at once. | Owner |
| **Gating anything customizable behind gameplay** | Owner rule (O-2). Skins, sonar looks and any other customization are always free to choose. The Gemini merge extends it to modes: no gating of skins or modes. | Owner |
| Weapons, offensive shooting, or LIDAR as damage spam | It cheapens hush and the Stalker dread; the game is about evasion, acoustics and sight. | Both |
| Enemy-variety bloat | Five arcade monster types turn suspense into twin-stick noise. | Gemini |
| Stat upgrades, currencies, shops, skill trees | Never gate movement speed, LIDAR cooldown or health behind grind; keep rewards cosmetic or experiential. | Both |
| Lives and game-over screens | Same-seed retry is the identity. | Claude |
| Score, leaderboards, or timers in default play | Claude wrote "timers outside Hardcore" before L-1 made Hardcore the default; the Gemini merge says "non-default timers". Neither mode has a timer today. Read both as: a timer is only ever an opt-in modifier. | Both |
| Open world, minimap, compass | It kills the memory loop. | Both |
| HUD meters, bars, numbers and icons | Keep every cue in the world: light radius, guttering, sound, contour colour. | Both |
| Textured floors or grey fog-of-war | Any continuous floor texture ruins the pure black contrast that bloom and thin LIDAR strokes depend on. | Gemini |
| More dialogue or exposition | The aphorisms are the voice. | Claude |
| Jump-scare gore | Stalkers should be presence, not spectacle. | Claude |

### 8.6 Unified plan

Effort: S / M / L. iPad GPU risk: None / Low / Med. "Gain" means the item should free GPU time (Gemini's estimates, unmeasured).

**Phase 0: read and measure (one device session, no code).** Both audits' performance ordering depends on readings neither had. Claude's plan had this as "device checks"; Gemini's plan assumed its estimates. The Gemini merge schedules the same session after the control and mode work, as its Phase 2.1. Take the readings with Hardcore on, since it becomes the default (L-1).

| Reading | Decides |
|---|---|
| Bloom off / CRT off on the shipped build | Whether PERF-4 is worth doing (contradiction 5) |
| Lights toggle and draw count at Depth 6 | Whether to reopen mesh lights, PERF-3 (contradiction 4) |
| Entity layer and particle draw count at Depth 6 | PERF-1 |
| Stroke count and `render*` after 15+ pulses | PERF-2 |
| Hardcore: frame-time spikes; first frames on entering a cave | PERF-6, RISK-2 |
| The Sentry map reveal live on the iPad (listed as a missing reading in `docs/performance.md`; scheduled by the Gemini merge) | BUG-6, PERF-5 |
| Hold a finger dead-center on the orb; right-click on desktop; tap with `?debug` open; reconnect a pad with a button held | BUG-2, BUG-4, RISK-3, BUG-5 |
| Read the light-out and exit cards once for tone | Out-of-tune item 5, before any text work |
| Touch: lift the finger while moving, both far from and near the ball | FEEL-6: whether a release should keep inertia (O-3) |

**Phase 1: trust in controls and caves.**

| Item | What | Why it matters | Effort | GPU risk | From |
|---|---|---|---|---|---|
| 1.1 | Gamepad edge logic as a pure helper with tests; fix the reconnect edge (BUG-5); snap-back filter as a pure helper with a return-through-deadzone test (RISK-1, AGENT-7) | Spurious pulses or pauses break trust in the controls, and the helpers make `InputManager` safe for agents to edit. | S | None | Claude phase 1 |
| 1.2 | Center-anchor all entity sprites (ARCH-3, owner 2026-12-09) and update the CLAUDE.md coordinates gotcha in the same change; this fixes the pointer stop-zone and camera offset (BUG-2). Mouse button check (BUG-4) | Felt within seconds of booting on touch and mouse, and unblocks JUICE-11. | M | None | Gemini 1.2 (C2, C4); owner |
| 1.3 | Cave solvability guardrail: fixed seeds, depths 1 to 7, gates as walls; fix `PracticeRooms.test.ts` to block gate tiles (BUG-1) | Protects puzzles from future generator changes, and is the first step of the sanctuary redesign (1.11). In both audits' top three. | S | None | Both |
| 1.4 | Touch, one finger only (O-1): a tap-versus-drag threshold so double-tap LIDAR never steers the ball (BUG-3, FEEL-1); `preventDefault` or pointer event unification (RISK-3, FEEL-4) | One-finger iPad play for your daughters without taps jerking the ball. | M | None | Gemini 1.2, minus its two-thumb part |
| 1.5 | Edge-case sweep: map-reveal mask and flash cleanup (BUG-6), `color-mix` fallbacks (BUG-7), transition phase guards in `CollisionDispatcher` (BUG-8), continuous-contact sting re-check (BUG-9), previewer delta (BUG-10), gamepad-start music (RISK-4), the half-exposed Stalker pulse test (RISK-6), the service worker comment (RISK-5) | Closes the remaining code-confirmed bugs and the small suspected ones. | S to M | None | Gemini 1.3; the Gemini merge 1.4 for RISK-5 and RISK-6 |
| 1.6 | Hardcore render path: stop the per-frame child rebuild (PERF-6) and fix the mask order (RISK-2). Do it with 1.10, since that path becomes the default. | Fewer GC hitches on a low-RAM iPad, on what will be every player's path. | M | Low (the fix reduces churn) | Claude phase 1; L-1 |
| 1.7 | ~~Decide on forked RNG sub-streams (AGENT-1)~~ Decided (owner, 2026-12-09): fork in the same change as 1.11, so every cave is regenerated once. | n/a | n/a | n/a | Gemini 1.1; owner |
| 1.8 | Control-scheme option for gamepad and mouse: existing and thrust (FEEL-5); playtest touch release inertia (FEEL-6); mouse tuning toggles for hold-to-steer and direction snap, built first since they inform the mouse scheme (FEEL-7). Y fires LIDAR in both schemes. Physics-contact tests (AGENT-3): not now; pure extraction instead. | Settles steering feel by playing both, and lets players keep a preference. | M | None | Owner (O-3); Gemini 1.3 for the tests |
| 1.9 | Sentries and HUD: every Sentry for the reveal with lower spawn counts tuned by play (PLAY-10), remove the pips (PLAY-11) and add the rising pitch per pickup as the progress cue (the sound half of JUICE-12), depth and practice labels on the pause screen only (PLAY-12) | A cleaner screen, and the reveal becomes something earned without becoming a chore. | S to M | None | Owner (O-4; 2026-12-09) |
| 1.10 | **Hardcore as the default experience, plus Wander Mode (L-1).** Promote today's Hardcore behaviour (entity masking, 1.8 start zoom, 1.3 clear zoom, full-cave reveal on the last Stalker) to default play; add Wander Mode (no Stalkers, `lightFade: 0`, start zoom 1, its own gentler light-out card set) to the Modes drawer; keep today's unmasked play as a Modes entry; Sentry Echoes on by default (PLAY-2) | The dark-cartography experience and the full-cave reveal reach every player, and younger players get a pressure-free mode. | S to M | None | Locked (L-1) |
| 1.11 | **One exit sanctuary with K switches (L-3, section 8.7).** Distance-transform placement, K organic gate rings, the non-entrapment check, sibling motes, the distant ring ping and the K-step cadence, with the RNG fork (AGENT-1) in the same change. Starts from the guardrail in 1.3. | Replaces square cages and early exits with real exploration, and saves 2 static lights at depth. | M to L | None (saves 2 lights) | Locked (L-3) |

**Phase 2: iPad headroom.** Do each item only if its Phase 0 reading supports it.

| Item | What | Effort | GPU risk | From |
|---|---|---|---|---|
| 2.1 | Particles: cull off-screen containers, share containers per layer, mipmapped or smaller soft-circle frame, interpolated trail emission (PERF-1, RISK-7) | S | Gain (est. 2.5 ms) | Both (Gemini 2.1, Claude phase 2 "shared particles") |
| 2.2 | LIDAR: one retained mesh, or baked chunks (PERF-2) | M | Gain (est. up to 5 ms late in a cave) | Both (Gemini 2.2) |
| 2.3 | Lights on the fan mesh (PERF-3), only if the reading reopens T12 (owner, 2026-12-09) | M | Gain (est. 2 ms) | Gemini 2.2 |
| 2.4 | `BloomCrtFilter`: noise texture, skip zeroed terms, alpha fix, inline Kawase, drop `pixi-filters` (PERF-4, JUICE-6) | S to M | Gain (est. 1.5 ms) | Gemini 2.3 |
| 2.5 | Lightmap blend mode, wall culling (PERF-5); skip unchanged light polygons (PERF-7); allocation trims (PERF-8) | S | Small gain | Both |

**Phase 3: signature juice and identity.**

| Item | What | Why it matters | Effort | GPU risk | From |
|---|---|---|---|---|---|
| 3.1 | Wavefront ripple behind a `?debug` toggle, then A/B on the iPad (JUICE-1) | The signature "hear it" moment, in both audits. | M | Low | Both |
| 3.2 | Light-out desaturate and crush, plus the iris transition (JUICE-2, JUICE-3) | Failure feels deliberate, not punitive. | M | Low | Claude |
| 3.3 | Skin-paired sonar with intro preview (JUICE-7); needs `SonarStyle` threading (ARCH-2b) | Solves the rainbow clash; gives skins identity. | M | Low | Gemini 3.2 |
| 3.4 | ~~Normal-mode masking of dark entities (JUICE-14)~~ Superseded by 1.10: Hardcore masking becomes the default (L-1). | n/a | n/a | n/a | Gemini 3.1; superseded |
| 3.5 | Tactile micro-life: dust (JUICE-9), torch flicker and ember (JUICE-8), Sentry implosion (JUICE-12; its pitch ships in 1.9), velocity stretch and sparks (JUICE-11), contour drips (JUICE-10) | Caves feel alive without visual noise. | M | Low (est. 0.3 ms) | Both |
| 3.6 | Small zero-cost touches: depth-band tint (JUICE-13), luminous cursor (JUICE-16), haptics where supported (JUICE-17), Stalker noise presence (JUICE-4) | Mood and controller satisfaction for almost nothing. | S each | None | Claude |
| 3.7 | Health notch prototype behind a toggle (JUICE-15; locked, L-2). Also the sting chromatic split (JUICE-5) behind a `?debug` toggle, judged by eye (owner, 2026-12-09). | Tests tablet readability of health without a HUD bar. | S | None to Low | L-2; Gemini |

**Phase 4: gameplay expansion.**

| Item | What | Effort | GPU risk | From |
|---|---|---|---|---|
| 4.1 | Clean agent seams first: `PlayerHealth` (ARCH-7), pure `TrailHistory` (ARCH-2a), entity registration consolidation (AGENT-2), finish `LevelContext.services` and add its guardrail (ARCH-5), split `SaveProgress` from `SkinManager` (ARCH-6), fix the stale doc claims (AGENT-4), remove or label the preview-only presets (AGENT-6), `CaveSession` extraction (ARCH-8) | M | None | Gemini 4.1, with Claude's guardrail gap |
| 4.2 | Seed copy and sharing (PLAY-3); skins stay free (PLAY-9). Sentry Echoes on by default (PLAY-2) moved to 1.10 with L-1. | S | None | Claude, Gemini |
| 4.3 | ~~Gate chains, choke-point seals and Rift exits~~ Replaced by the sanctuary redesign in 1.11 (L-3). | n/a | n/a | Both; replaced |
| 4.4 | Hush as a Modes prototype, spec first (PLAY-5) | M | None | Claude |
| 4.5 | Echo Flare (PLAY-6) | M | Low | Gemini 4.2 |
| 4.6 | Acoustic surfaces (PLAY-7), after ARCH-1 | L | Low | Gemini 4.3 |
| 4.7 | Memory made visible (PLAY-8) | Not sized | Unknown | Claude |

**Park for later (union of both lists).**

- New Stalker AI variants (Claude).
- More aphorism text beyond the gentler Wander set (Claude).
- Any co-op or multiplayer (Claude).
- Hardcore expansions, until the base mode's tone is confirmed with your daughters (Claude).
- Any new full-screen pass (Claude).
- Final audio and art (#96, #97): the custom Stalker sprite, `stalkerHit` / `stalkerDeath` / `lightOut` sounds (Gemini). Needed before a commercial 1.0, independent of architecture.
- Store licensing audit of assets (#119) (Gemini).

**First tickets.**

| | Gemini's order | Claude's order |
|---|---|---|
| 1 | Center-anchor entities plus the touch/controller overhaul (C2, C3, C4, turn-rate steering): "felt within 5 seconds of booting". Its second-thumb LIDAR tap is rejected under O-1. | Reconnect-edge fix with a pure helper and tests: smallest change, immediate controller trust, makes `InputManager` safe to edit. |
| 2 | Cave solvability guardrail plus forked blueprint RNG. | Wavefront ripple as one uniform behind a `?debug` toggle, A/B'd on the iPad. |
| 3 | GPU pass: particle culling and mipmaps, blue-noise filter, retained LIDAR mesh. | Switch-reachability guardrail, then a gate-chain spec. |

**The Gemini merge ordered them:** (1) input, center-anchoring and touch, which included the two-thumb LIDAR tap (rejected under O-1) and turn-rate steering (parked under O-3); (2) Hardcore as the default plus Wander Mode, with the `LightRenderPipeline` fixes; (3) the single-exit sanctuary with its solvability guardrail.

**Recommended merged order:**

1. **Small control fixes with tests (items 1.1 and 1.2).** Claude's ticket 1 plus the two cheapest parts of Gemini's ticket 1 (BUG-2, BUG-4). All small, all testable, none change how the game is meant to feel. Item 1.2 is now the full center-anchor change (owner, 2026-12-09), so it is medium, not small. The one-finger tap threshold (1.4) and the control-scheme option (1.8) follow, because they change feel and need playtesting, not just a test. The Sentry and HUD changes (1.9) are small and can go alongside.
2. **Hardcore as the default plus Wander Mode, with the Hardcore render-path fixes (items 1.10 and 1.6).** A locked decision, small to medium, and it changes what every later reading and playtest measures, so it goes before the device session.
3. **Cave solvability guardrail (item 1.3), as the first step of the sanctuary redesign (item 1.11).** The only ticket in all three orderings.

After those: the Phase 0 device session with Hardcore on, then the wavefront ripple prototype (item 3.1). The session costs no code and decides which Phase 2 items are real. The ripple is cheap in every estimate and is the one piece of juice all three documents chose.

### 8.7 Gate redesign: one exit sanctuary, K switches (L-3)

From the Gemini merge (its Part 2, section 5). Kept in full because neither audit contained it.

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

A switch then cannot spawn inside a ring or in a corridor blocked by one. Add a fast depth 1 to 7 Vitest guardrail, and update `PracticeRooms.test.ts` to treat gate tiles as blocked during switch validation. This is the guardrail from BUG-1, made strict.

**C. Legibility without a HUD**

In the default, masked darkness a player may find the sanctuary first or a switch first. Three cues make the number of switches and the locks remaining clear in either order.

1. **At the sanctuary: K concentric coloured gates.** Each ring has its own group id (0 to K-1) and its own high-contrast colour, paired with its switch. Walking a light up to the exit, whose static light illuminates the sanctuary, shows 1, 2 or 3 nested rings pulsing around the core, with no numbers. Pressing any switch, in any order, dissolves its ring at once (`Level.onSwitchPressed`, `NavGrid.unblockGroup`), so the sanctuary always shows the colours still unpressed. Sonar: closed rings give a faint coloured contour shimmer when a LIDAR wave sweeps them, so pinging toward the sanctuary from afar previews the arcs in the dark.
2. **At each switch: sibling lock satellites.** Surround each switch with K small orbiting or anchored motes: one bright one in the switch's own colour and K-1 smaller ones tinted with the other switches' colours, dimming or vanishing as those are pressed. The first switch a player finds in a dark cave then says, without text, how many switches there are and what colours the others have. The source calls these "resonance pips"; they are in-world, not the HUD pips removed by O-4.
3. **On activation: a distant ring and a K-step cadence.** When a switch is pressed, fire one expanding coloured `LidarManager.ring` beacon at the exit's position on the unmasked LIDAR layer. Even across 60 m of dark rock the player sees a ring bloom where the seal broke, which teaches where the sanctuary is without a compass. Voice the activations as an unfinished-to-resolved cadence: the first switch is a root tone and a stone unlatch (unresolved), the second a rising fifth, and the last a full octave or triad bloom with a warm sub-bass release, announcing from anywhere in the cave that the sanctuary is open.

**Editor's notes on building it** (from the code and the project rules, not from the source)

- **Unmeasured claims.** The 0.2 ms distance-transform cost and "eliminates the placement failures" are assertions. Level build is not per-frame, so the cost matters little; the failure rate should be re-measured by the guardrail test.
- **Every cave changes.** The golden pins move and `OG_SEED` needs re-verifying, since Depth 1 placement changes too. If the RNG streams are to be forked (AGENT-1), do it in the same change so caves are regenerated once.
- **Gates are tiles today.** `NavGrid` blocks gate tiles until their switch opens, and the Stalker's pathfinding relies on that. `LevelSkeleton` stores gate positions as tile lists and each gate is a 1x1 entity. Curved chain rings need a tile footprint for `NavGrid` and the BFS, plus a new non-tile body and renderer, which runs into the one-sprite `BaseEntity` and hardcoded skeleton arrays (ARCH-4). That is why this is M to L, not S.
- **Chords, not arcs.** The rings must be traced as chords; stroking PIXI arcs is forbidden by a CLAUDE.md gotcha and a guardrail test. The design already says so.
- **K colours.** They have to pass the skin ΔE rule against the other entity colours and stay clear of the sonar palette (JUICE-7).
- **Config check.** `numExits: 3` at standard size and `maxTotalLights: 40` are in `config/ProcGenLevelsConfig.ts` as stated. The one-static-light-per-exit-and-switch count was not re-checked.
- **Owner rules.** Nothing in this design is gated (O-2) and none of it involves touch input (O-1).

---

## 9. Decisions

### 9.1 Decided

| Question | Outcome | Where it comes from |
|---|---|---|
| Two-thumb touch controls? | Never (O-1). | Stated to the editor |
| Should cosmetics or any customization ever be earned? | No. Nothing customizable is gated behind gameplay (O-2). | Stated to the editor |
| Change steering feel? | Touch keeps the instant direction change unless playtesting says otherwise. Gamepad and mouse get selectable schemes, existing and thrust (O-3, FEEL-5). | Stated to the editor |
| Buttons under the thrust scheme? | Controller: only Y and RB fire LIDAR, A is thrust, and A still skips cards. Mouse: Space fires LIDAR (FEEL-5). | Stated to the editor |
| How is mouse steering settled? | By tuning toggles for hold-to-steer and direction snap, added as an enhancement (FEEL-7). | Stated to the editor |
| Thrust heading when the stick is released? | No stick direction, no thrust. Force is applied only while the stick gives a direction (FEEL-5). | Stated to the editor |
| Sentry reveal rule and HUD | Every Sentry for the reveal, no pips, depth on the pause screen only (O-4). | Stated to the editor |
| What is the default experience, and what is the calm mode? | Hardcore is the default. Wander Mode ("Free Play") has no Stalkers and no light fade (L-1). | Gemini merge |
| Should dark entities be hidden in the dark by default? | Yes, through Hardcore becoming the default (L-1). | Gemini merge |
| Health notches on the light ring? | Prototype them behind a toggle and judge on a tablet (L-2). | Gemini merge |
| Exits, gates and switches | One organic exit sanctuary, K switches, no switch ever behind a gate (L-3, section 8.7). | Gemini merge |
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

### 9.2 Follow-up work from the 2026-12-09 answers

No decision is open. These are the pieces of work the answers leave to be done, not questions.

| # | Follow-up | From |
|---|---|---|
| 1 | Tune the new Sentry spawn counts by playtesting, at Depth 1, Depth 3 and full size. | Decision 5 |
| 2 | Write the gentler light-out card set for Wander Mode. | Decision 15 |
| 3 | Mouse hold-to-steer off means "always follow the cursor": decide in play what happens when the cursor sits on the ball (today a pointer within the stop-zone stops steering). | Decision 4b |
| 4 | Take the Phase 0 Lights-toggle reading; it decides whether PERF-3 goes ahead. | Decision 10 |

---|---|---|---|
| 1 | Does the two-finger pinch zoom stay? | It is the only multi-touch input in the game and is a zoom gesture, not a play control. Keep it, or remove it so touch is strictly one finger (zoom would then need another route on touch). | O-1 follow-up |
| 2 | Does O-1 cover gamepads? | This document reads it as touch only, since a gamepad uses both thumbs and the thrust scheme is stick plus A. Confirm. | O-1 follow-up |
| 3 | Steering: options or turn-rate? | The Gemini merge puts turn-rate steering in its first ticket. This document follows O-3 (options, touch keeps the snap, turn-rate parked). Confirm. | O-3 vs the Gemini merge |
| 4 | Thrust scheme details | Two small ones left. Should Y also fire LIDAR in the existing scheme, so the button does not move when a player switches schemes (FEEL-5)? And what does mouse steering do with hold-to-steer switched off (FEEL-7)? | O-3 follow-up |
| 5 | Sentry counts once all are required | Keep 7 / 12 / 20 per cave so the reveal is a completionist reward at depth, or lower the spawn counts. | O-4 follow-up |
| 6 | Any progress cue once the pips are gone? | None, or the rising pitch per pickup (JUICE-12). | O-4 follow-up |
| 7 | Does the `PRACTICE n / 3` label go with the depth label? | Same HUD element. | O-4 follow-up |
| 8 | Under L-1, does an unmasked mode remain? | Retire today's normal play, or keep it as a Modes entry. JUICE-14 only matters if it is kept. | L-1 follow-up |
| 9 | Does Wander Mode keep Hardcore's masking and the 1.8 start zoom? | Claude's concern was that the zoom may frustrate younger players, and Wander is the mode meant for them. | L-1 follow-up; Claude |
| 10 | Reopen mesh lights (T12)? | Only with a reading, per `docs/performance.md`. The Gemini merge puts it in its Phase 2.3. | Gemini vs Claude |
| 11 | Allow Planck in tests? | Keep tests pure, or add a small headless physics-contact suite. Changes a CLAUDE.md rule. The Gemini merge includes it in its edge-case sweep. | Gemini |
| 12 | Fork the RNG streams? | One-time regeneration of every cave, golden pins and `OG_SEED`, in exchange for isolated future changes. Cheapest to do together with 1.11. | Gemini |
| 13 | Center-anchor all sprites? | Minimal fix (use the body center where it matters), or the convention change (ARCH-3), which also means editing the CLAUDE.md gotcha. The Gemini merge chooses the convention change. | Gemini |
| 14 | Chromatic split on stings? | Prototype and judge, or skip. | Gemini vs Claude |
| 15 | Light-out card tone | Read the cards; decide whether younger players, or Wander Mode, get a gentler set. | Claude |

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
| ARCH-8 | `World.ts` coordinator size | 4.1 | - |
| ARCH-9 | Early return skips the input update | No plan item | Practically unreachable; neither audit proposes a change |
| ARCH-10 | `getAllLights()` allocates per frame | 2.5, with PERF-8 | - |
| AGENT-1 | One RNG stream, opaque golden hashes | 1.11 (decided: fork with the sanctuary) | - |
| AGENT-2 | 12-file ripple to add an entity | 4.1 | - |
| AGENT-3 | No physics-level tests | Not now (decided: pure extraction) | Contact bugs slipping through |
| AGENT-4 | Doc drift that passes `docRefs.test.ts` | 4.1 | - |
| AGENT-5 | Guardrails match patterns, not invariants | 1.3 covers the solvability invariant. The regex limits have no plan item. | - |
| AGENT-6 | Dead presets escape knip | 4.1 | - |
| AGENT-7 | Stick snap-back logic has no tests | 1.1 | - |
| BUG-1 | No switch-reachability check | 1.3, then 1.11 | - |
| BUG-2 | Pointer stop-zone centered on the sprite's corner | 1.2 | - |
| BUG-3 | Each tap of a double-tap steers the ball | 1.4 | Playtest: it changes touch feel |
| BUG-4 | Right-click sticks steering on | 1.2 | - |
| BUG-5 | Gamepad reconnect reads held buttons as presses | 1.1 | - (a device repro is still wanted) |
| BUG-6 | Map-reveal mask facets, flash geometry retained | 1.5 | - |
| BUG-7 | `color-mix()` has no fallback | 1.5. The pip case goes away with 1.9. | Which iPadOS version the test iPad runs |
| BUG-8 | Contacts fire sounds and unlocks during transitions | 1.5 | - |
| BUG-9 | A Stalker in continuous contact cannot sting twice | 1.5 | - |
| BUG-10 | Particle previewer binds a constant delta | 1.5 | - |
| RISK-1 | Stick snap-back history stale inside the deadzone | 1.1 | - |
| RISK-2 | Hardcore mask added before its group | 1.6 | Phase 0 step-capture |
| RISK-3 | Touch handlers do not call `preventDefault` | 1.4 | Phase 0 tap check |
| RISK-4 | Gamepad Start can leave music silent on iPadOS | 1.5 | Device check |
| RISK-5 | Service worker takes over open pages | 1.5 | - |
| RISK-6 | Half-exposed Stalker takes no pulse damage | 1.5 | Unit test first |
| RISK-7 | Trail particles clump at low frame rates | 2.1 | - |
| PERF-1 | Particles: no culling, one draw per effect, oversized texture | 2.1 | Phase 0 reading |
| PERF-2 | LIDAR glow strokes | 2.2 | Phase 0 reading |
| PERF-3 | Lights: sprite plus stencil mask | 2.3 | Phase 0 reading (decided: go only if it shows the cost) |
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
| FEEL-1 | Tap-versus-drag threshold | 1.4 | Playtest |
| FEEL-2 | Second thumb fires LIDAR | Rejected (O-1) | Never |
| FEEL-3 | Turn-rate steering | Parked (confirmed) | - |
| FEEL-4 | Pointer event unification | 1.4 | - |
| FEEL-5 | Selectable control schemes | 1.8 | - |
| FEEL-6 | Touch release inertia | 1.8 | Phase 0 playtest |
| FEEL-7 | Mouse tuning toggles | 1.8, built first | Follow-up 3 (cursor on the ball) |
| PLAY-1 | Wander Mode | 1.10 | Follow-up 2 (the gentler card set) |
| PLAY-2 | Sentry Echoes on by default | 1.10 | - |
| PLAY-3 | Seed sharing | 4.2 | - |
| PLAY-4 | One exit sanctuary, K switches | 1.11, with the RNG fork | 1.3 first |
| PLAY-5 | Hush | 4.4 | A spec |
| PLAY-6 | Echo Flare | 4.5 | ARCH-2a (4.1); no tracking issue |
| PLAY-7 | Acoustic and luminous surfaces | 4.6 | ARCH-1; no tracking issue |
| PLAY-8 | Name and reward memory | 4.7 | - |
| PLAY-9 | Nothing customizable is gated | A rule, no work | - |
| PLAY-10 | All Sentries for the map reveal | 1.9 | Follow-up 1 (tune the counts) |
| PLAY-11 | Remove the Sentry pips | 1.9 | - |
| PLAY-12 | Depth on the pause screen only | 1.9 | - |

**Open GitHub issues and where they sit here.** #118 (customizable sonar look) is JUICE-7 with ARCH-2b and the wall-cling part of PERF-2. #96 and #97 (Stalker and light-out sound and art) and #119 (licensing audit) are in the park list in section 8.6.

---

## Appendix: where each original item went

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
| Claude avoid list | Section 8.5; the "gating" line is corrected in contradiction 7 |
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

### What the final pass changed (2026-12-09)

The base is `2026-12-08-claude-unified-audit.md`. Every row, bullet and plan item of the Gemini merge was checked against it. No finding was missing. The base's IDs are unchanged. What was added or corrected:

| Change | Where |
|---|---|
| Details only the Gemini merge had: the player-view mask stays when lights move to the fan mesh, and the fill estimate | PERF-3 |
| `mediump` colour math and the saved third render target | PERF-4 |
| The estimated cost of the retained mesh itself | PERF-2 |
| The `${seed}/surfaces` sub-stream | AGENT-1 |
| Hush stated in both directions (quiet shrinks what Stalkers hear, impacts and pings carry further) | PLAY-5 |
| The map-reveal reading that `docs/performance.md` lists as missing | Phase 0 |
| Two risks the Gemini merge scheduled and the base plan did not | Plan 1.5 (RISK-5, RISK-6) |
| A finding neither plan scheduled | Plan 4.1 (AGENT-6) |
| PLAY-2 was scheduled twice (1.10 and 4.2) | Plan 4.2 |
| "Timers outside Hardcore" no longer made sense once Hardcore is the default | Section 8.5 |
| Three wrong section references | Section 1.3 |
| FEEL rows put in number order | Section 8.3 |
| "The document on main" renamed "the Gemini merge", since both merges are on `main` now | Throughout |
| The item index, including five findings with no plan item | Section 10 |
| Issue states re-checked, and the check that the code has not changed since `f7c8014` | Appendix, header |

Not carried over from the Gemini merge, by owner direction: its two-thumb touch items (O-1), turn-rate steering as planned work (O-3, parked as FEEL-3), and its statement that collecting all Sentries triggers the map reveal today (the code uses a fraction; O-4 is what changes it).

### Owner answers (2026-12-09)

The owner answered all 15 open decisions. They are recorded in section 9.1 and applied to every item they touch: contradictions 4, 6 and 8; ARCH-3, BUG-2, AGENT-1, AGENT-3; out-of-tune items 5 and 8; JUICE-5, JUICE-11, JUICE-12, JUICE-14; FEEL-3, FEEL-5, FEEL-7; PLAY-1, PLAY-10, PLAY-12; plan items 1.2, 1.7, 1.8, 1.9, 1.10, 1.11, 2.3, 3.5, 3.7 and the park list; and the item index. One placement is the editor's, not the owner's: the rising pitch (the sound half of JUICE-12) moves into plan item 1.9, because once the pips are gone it is the only progress cue.
