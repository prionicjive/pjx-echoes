# Spec: Hush, Echo Flare, acoustic surfaces, memory made visible (#157)

Status: **parked until 1.1.0** (2026-12-11). Taylor: no additional player abilities or gameplay enhancements like these until the 1.1.0 release. Nothing here is built. When 1.1.0 starts, Taylor reviews this draft and answers the open decisions in section 7 before any code starts. Each idea then gets its own issue, ticked on the umbrella #157.

Sources: issue #157, audit IDs PLAY-5 to PLAY-8 and ARCH-1 (`docs/audits/2026-12-09-final-unified-audit.md`, sections 3, 7 and 8.4), backlog WP-25. It builds on the #155 seams merged in PR #193: `TrailHistory` (ARCH-2a), `PlayerHealth` (ARCH-7), `SCATTERED_ENTITIES` (AGENT-2), `LevelContext.services` (ARCH-5) and `CaveSession` (ARCH-8).

This file sits in `docs/specs/`, which the doc-reference guardrail does not read, so it can name symbols that do not exist yet. Names marked *(new)* are proposals.

## 0. Rules that bind all four

- **O-1, one finger on touch.** Steering is hold, a flick is a swipe, a double-tap is LIDAR. Nothing here may need a second finger while steering. Pinch zoom stays a zoom gesture.
- **O-2, nothing customizable is gated.** None of these features unlocks a look, a mode or anything else. Every Modes row stays free to flip.
- **Audit 8.5, experiential rewards only.** No meters, counters, currencies or HUD icons. Every cue lives in the world: light, sound, rings, contour colour.
- **No weapon creep.** The flare stuns, it never damages. LIDAR stays the only thing that hurts a Stalker.
- **Pure logic, tested.** Each rule below lives in a pure module with Vitest tests, in the style of `StalkerBrain`, `PlayerHealth` and `TrailHistory`. Entities and managers only wire it up.
- **Seeded order.** Anything new that cave generation draws goes at the end of the `LevelBlueprint` RNG order, so existing caves keep their draws.

## 1. The shared piece: a noise bus

PLAY-5 (Hush) and PLAY-7 (crystal, water) both decide what Stalkers hear, and the flare can make noise too. So they share one small system, built first with whichever feature lands first.

Today a Stalker hears exactly one thing: a LIDAR pulse fired within `StalkerConfig.senses.hearRange` (20 m), checked in `Stalker.onPulseFront` through `StalkerBrain.heard`. It then hunts the pulse's origin.

**Proposal.**

- A pure `NoiseEvent` *(new)*: `{ x, y, radius, kind }` in meters, where `kind` is `pulse | move | bump | crystal | ripple | flare`. The radius is how far it carries. It is a straight-line distance, as today (no muffling through rock in this version).
- `Level.emitNoise(event)` *(new)* hands it to every live Stalker. `StalkerBrain.heard` becomes `hear(event, x, y)` *(new)*: inside the radius, the strategy is alerted to the event's spot (`PursuitStrategy.alert`), exactly as a pulse alerts it now. Stalkers hunt the *sound*, never the player directly, so a decoy works.
- The LIDAR pulse becomes the first producer: a `pulse` event with radius 20 m. **With nothing else turned on, behaviour is identical to today**, and a test pins that.
- Only while `LevelContext.isGameplayActive()`, like the AI itself.
- Wander Mode has no Stalkers, so the bus has no listeners there and costs nothing.

## 2. Hush (PLAY-5), size M

**Goal.** Make restraint a skill. Slow, quiet play is hard to hear. Fast play, hard wall hits and rapid pings carry far.

**Rules** (pure `HushRules` *(new)*, all numbers in a config block so playtests can tune them):

| Source | Today | With Hush |
|---|---|---|
| LIDAR pulse | 20 m, always | Rhythm-based. A pulse after 4 s or more of no pulse carries **14 m**. Each pulse within 3 s of the previous one adds **+4 m**, up to **32 m**. Default play fires at most every 0.5 s (`LidarConfig.cooldown`), so spamming quickly becomes loud. |
| Moving | silent | Silent at or below a **creep speed of 2.5 m/s**. Above it, a `move` event every 0.25 s whose radius rises linearly to **8 m** at top speed (about 7 m/s). |
| Wall bump | silent (SFX only) | A `bump` event at the contact point. Radius **3 m per m/s** of impact speed above `AudioConfig.bumpMinImpactSpeed` (1.5 m/s), capped at **14 m**. The existing impact speed from `CollisionDispatcher` is reused. |

**What the player sees and hears** (no HUD):

- A loud bump or a loud ping draws a faint ring at its noise radius on the LIDAR layer (the existing `PulseRingStyle` look, dimmer), so a player learns how far each sound carries. Quiet movement draws nothing.
- The bump SFX volume follows the noise radius, so a soft touch sounds soft.
- Stalkers already show they heard: their glow switches to the hunt breath (`StalkerGlow`). That is the feedback loop.

**Where it lives.** The issue says to prototype it as a Modes entry. That means one `ModeSettingsData` boolean `hush` *(new)* plus one `Config.Intro.modes` row ("Hush: quiet play goes unheard"). Off: only pulses make noise, at today's fixed 20 m. Whether it ships off or on by default is **Decision A** (section 7).

**Tests.** Pulse rhythm (quiet, stacking, cap), the move threshold and curve, the bump curve, the "Hush off equals today" pin, and the brain hunting a noise spot rather than the player.

## 3. Echo Flare (PLAY-6), size M

**Goal.** Give the Sentry-lengthened trail a use, and give the player one counter to a Stalker that is not LIDAR. It links Sentry collection, the path you took and Stalker counterplay.

**What it does.**

1. The player triggers it (inputs below). The flare burns the trail that is stored *beyond the base length*. The base is 0.5 s (`PlayerTrail.json` `maxAge`), and each Sentry adds 0.42 s (`Config.Player.particleTrailMaxAgeIncrement`), capped at 7.5 s.
2. With no Sentry yet (nothing beyond the base), it fizzles: a short sputter sound and a puff at the orb, no effect, no cost.
3. Otherwise a fuse runs **backward along the real path**, from the orb to the trail's tail, at 3x the speed it was laid (a 2.6 s trail burns in under 0.9 s). Each point it passes stays lit for **1.5 s**, then dies out.
4. Any Stalker within its body radius plus 0.4 m of a lit point is **stunned for 1.5 s and loses the scent**: its strategy goes back to idle, so it has to see or hear you again. No damage, no knockback.
5. The trail drops back to the base length. Further Sentries in the same cave grow it again. A new cave (or a light-out restart) starts a new `Player`, so a new trail, as today.
6. The burn makes a `flare` noise at the fuse head (6 m), so it can pull a Stalker onto the burning line.

**Build.**

- `TrailHistory` gains `spend()` *(new)*: returns the seconds above the base and resets the length.
- A pure `FlareFuse` *(new)* takes a snapshot of the trail points at ignition (the ring buffer keeps recording, so the burn needs its own copy), advances the fuse per physics step, and answers `touches(x, y, r)`. Stalkers query it in their step. About 150 points against at most a handful of Stalkers per step, which is negligible.
- **Look.** A new `EchoFlare.json` particle effect in `src/config/particles/`, so Taylor can tune it in the particle editor: sparks at the fuse head plus embers left along the line. One real `Light` rides the fuse head while it burns (about 4 m; tweened only through `light.tweenables`), so walls along the path light up. That is one extra light for under a second, inside `maxTotalLights`.
- **Masked play.** Stalkers outside the player's light stay masked. A Stalker stunned out in the dark is still hidden, and you see the flare's light, not the Stalker. That is acceptable for a first build; check it in the playtest.
- **Sound.** A new `flare` SFX (a fuse hiss) and a `fizzle` SFX, through `services.audio`. Taylor's audio items (#96) may replace them.

**Inputs** (via `ActionBindings` → `PlayerActions.echoFlare` *(new)* → `Player.handleInput`, as the "Add a player ability" recipe says):

| Device | Binding | Why |
|---|---|---|
| Keyboard | **Shift** (either) | Free today. |
| Gamepad | **B** (button 1) and **LB** (button 4) | Both free in both schemes. A / Y / RB stay LIDAR, A stays Thrust in the Thrust scheme. |
| Mouse | **Right button** | Free today. Needs `preventDefault` on `contextmenu` over the canvas. `MouseButtons` keeps it out of steering. |
| Touch | **Decision B** (section 7) | One finger only (O-1). |

The touch options, all one finger:

- **Hold on the orb (recommended).** Press and hold on your own orb for 0.5 s. On touch, holding inside the stop zone (`inPointerStopZone`) already stops the ball dead, so this is a deliberate act with a cost: you stop to light the fuse. A ring closing around the orb shows the hold charging. Lifting early cancels it and nothing happens. It never touches `Player.handlePointerRelease`, which is mouse-only now (touch always coasts, FEEL-6). Risk: a player who rests a finger on the orb to stop would flare by accident. That is why the charge ring exists, and a small radius keeps resting near the orb safe.
- **Triple-tap.** Easy to find, but the first two taps already fire LIDAR, so every flare would also ping. That is loud (Hush) and costs a cooldown.
- **No flare on touch.** Simplest, but iPad players (the owner's daughters) would miss the feature.

**Tests.** `spend()`, fizzle at the base, fuse progress and lit window, `touches`, stun and scent loss in `StalkerBrain`, and the new `ActionMapping` bindings in `ActionMapping.test.ts`.

## 4. Acoustic and luminous surfaces (PLAY-7), size L, after ARCH-1

### 4.1 ARCH-1 first: surfaces that survive the contour pass

The CLAUDE.md "Add a special surface" recipe is not enough for real surfaces. Today `buildCaveContours` merges collinear edges and drops the tile kind, and `createChainsBodyFromLoops` makes one Planck chain per loop with one restitution, so physics, lights and LIDAR cannot tell which tile a wall segment came from. There is no floor layer and no per-step tile query in `Player.fixedUpdate`.

**Proposal**, as its own PR before any surface:

- **Tile kinds.** `TileKind` gains `Moss` and `Crystal` (solid: `isSolid` true) and `Water` (open: `isSolid` false). Every wall/open check already goes through `isSolid`.
- **Materials on contours.** Each contour segment keeps the material of the solid tile behind it: `ContourLoop` gains a per-segment material array *(new)*. The collinear merge stops at a material change. A cave with only plain walls merges exactly as today, so **every golden pin stays the same until a surface is stamped**.
- **Physics.** A loop is cut into runs of one material, each run its own chain fixture, with the material's restitution and the material in its user data, so contact routing can tell crystal from moss. The chain's ghost vertices (previous / next) are set across the cut, so the orb does not snag at a seam.
- **LIDAR.** The scan already knows which segment a ray hit. It now also gets that segment's material.
- **Floor query.** A pure `SurfaceMap` *(new)* built from the blueprint map answers `floorAt(x, y)` in meters. `Level` exposes it through `LevelContext`, and `Player.fixedUpdate` reads it once per step.
- **NavGrid.** No change. Moss and crystal are walls, water is open floor. Weighted traversal costs are not needed for this version.
- **Recipe.** CLAUDE.md "Add a special surface" is rewritten to match.

### 4.2 The three surfaces

| Surface | Kind | Behaviour | Look |
|---|---|---|---|
| **Moss / velvet stone** | wall | Swallows LIDAR rays: the pulse records no coverage there and the ray stops, so the map has dark gaps. Wall bumps against it make no `bump` noise and only a soft thud. | Under the player's light, a dim, desaturated wall stroke, so it reads as "soft" up close. LIDAR never paints it. |
| **Singing crystal** | wall | High bounce (restitution about 0.85, walls are 0.15). Struck by the orb (above the bump threshold) or by a pulse front, it rings: an **8 m secondary LIDAR scan** from the crystal (line of sight, mapping nearby rock) and a `crystal` noise of **16 m** at the crystal, which lures Stalkers there. Each crystal rests 3 s between rings. | A cold, bright contour colour when it rings, with a chime SFX. |
| **Mirror water** | floor | Low damping while on it (the player's `linearDamping` 0.35 drops to about 0.1), so the ball glides. The light shows **+25% radius** while on water: a modifier on top of `PlayerHealth.radius`, never a change to health, which is why ARCH-7 came first. Crossing faster than 3 m/s makes `ripple` noise (10 m, every 0.4 s) and draws ripple rings. | No floor texture (audit 8.5 forbids it). Water shows only through its effects: the bigger reflected light, the ripple rings, and a faint shimmer line along its edge when lit. |

### 4.3 Generation

Surfaces are stamped after map generation as **new RNG draws at the end** of the `LevelBlueprint` order (after Stalkers), with per-depth counts in `DepthScaling`, as the recipe requires. Moss and crystal take wall tiles that face open floor, in small runs. Water takes open floor pools away from the spawn and the exit. Each surface gets a practice glyph in `AsciiRoom`, so a practice room can teach it.

Proposed start depth: **Depth 2**. Depth 1 stays plain, so first caves stay simple and the OG screenshot (`OG_SEED`, Depth 1) does not change. Goldens change at Depth 2 and deeper, and those diffs get reviewed.

### 4.4 Tests

Contour material runs and the "plain cave unchanged" pin, the chain split, moss coverage gaps in `scanLidar`, crystal ring rest time, `SurfaceMap.floorAt`, the water light modifier, golden diffs reviewed.

## 5. Memory made visible (PLAY-8), size S

**Goal.** Name and reward knowing a cave. A light-out already rebuilds the same seed, so a retry is "the same cave again". Today nothing in the world says so.

**Proposal: embers where the light went out.**

- When the light goes out, `CaveSession` records the orb's position. `GameFlow` keeps it with the re-armed seed and depth (in memory only; a reload or a new cave forgets it).
- On the retry, a faint ember glows at that spot. It is a small additive sprite that breathes slowly, like `StalkerGlow`, not a `Light` (no light budget, no walls lit). It sits on the unmasked layer, so it reads from a distance like LIDAR memory does.
- Up to **3 embers** (the last three deaths in this cave), each older one fainter. They clear when you leave the cave through the exit.
- Passing over an ember does nothing. It is a memory, not a pickup.
- Wander Mode has no light-out, so no embers there.

**Considered and left out:** carrying the last run's LIDAR map over as faint lines. It would show the cave before you ping it, which removes the "remember" beat instead of rewarding it.

## 6. Build order and issues

| Step | Issue (after approval) | Size | Needs |
|---|---|---|---|
| 1 | Noise bus + Hush (sections 1, 2) | M | nothing |
| 2 | Echo Flare (section 3) | M | `TrailHistory` (done in #155) |
| 3 | Memory embers (section 5) | S | nothing |
| 4 | ARCH-1 surface materials (section 4.1) | M | nothing; no behaviour change |
| 5 | Acoustic surfaces (section 4.2, 4.3) | L | steps 1 and 4, `PlayerHealth` (done) |

Steps 1 to 3 are independent and can run side by side. Each one ends with `npm run check`, docs (gameplay-systems.md, CLAUDE.md where a recipe changes) and an owner play-test. All of it is 1.1.0 work (owner, 2026-12-11). How to split it inside 1.1.0 is **Decision C**.

## 7. Decisions for Taylor

- **A. Hush: default or opt-in?** Recommended: a Modes row, **off** by default, for the friends-and-family playtest. Promote it to default play once it feels right. Alternatives: on by default from the start, or no row at all (always on).
- **B. Echo Flare on touch.** Recommended: **hold on the orb for 0.5 s**. Alternatives: triple-tap, or no flare on touch.
- **C. Order inside 1.1.0.** Recommended: **Hush, Echo Flare and memory embers first**, then ARCH-1 and the acoustic surfaces, since they are the largest piece and change every cave from Depth 2 down. Alternative: all four together.

Settled in this spec unless Taylor says otherwise: the flare stuns and never damages; surfaces start at Depth 2; embers are in-session only; hearing is straight-line distance.
