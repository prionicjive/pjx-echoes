# Gameplay systems

Depth scaling, Sentry map reveal, Sentry Echoes, the Stalker, light as health and game-feel juice.

## Depth scaling

- Procedural caves are a pure function of depth (`levelsCompleted + 1`, via `CaveSession.nextDepth()` from `SaveProgress`), so `(seed, depth)` fully determines a cave.
- `DepthScalingConfig` (in `ProcGenLevelsConfig.ts`) holds:
  - `ramp` keyframes (Depth 1 and 3): cave `size`, `percentOpen`, `maxWalkers`, `numExits` (= switch/gate groups), gate radius, torch/sentry/stalker counts (the Sentry count is also the map-reveal target, #136; the rows are checked with `satisfies`, so a missing field fails tsc);
  - `fullSizeDepth` (6) and the `fullSize` counts;
  - `beyondFullSize`: past full size, one more Stalker every 3 depths, up to 6;
  - `maxTotalLights` (40).
- `utils/DepthScaling.ts` `resolveProcGenForDepth(depth)` linearly interpolates between keyframes.
  - Integers are rounded; size is rounded to even.
  - The endpoint keyframe is `Standard`'s own values plus `fullSize`.
  - Every depth ≥ `fullSizeDepth` is the same cave, so deep runs never grow past the caps; only the Stalker count keeps rising (`beyondFullSize`; Stalkers have no light).
  - Spawn/exit/switch distances keep Standard's ratios to the cave size. Stalkers never spawn closer than `STALKER_SPAWN_FLOOR` (21 m: one past their 20 m hearing range, so the first pulse from the spawn cannot call one over).
- It returns `{ options, summary }`.
  - `LevelBlueprint.buildProcGenBlueprint` takes the resolved `ProcGenLevelOptions` (no tuning numbers in it).
  - The optional `torchCount`/`sentryCount` replace the density `*Chance` fields; `stalkerCount` has no `*Chance` (absent = none).
- **Light budget:** player + 2 per exit group + torches + sentries ≤ `maxTotalLights`.
  Sentries (dynamic lights) are trimmed first. Stalkers have no light, so they are not counted.
- Tune the table in the config, not in code.
- The `?debug` overlay's state block shows `Depth N | Cave WxH | … | T S K counts | reveal N | lights N` (built by `FlowLabels.caveDebugLine`).
- Tutorial rooms never go through this.
- **Changing Depth 1's tuning changes the OG screenshot** (see `build-and-deploy.md`).

## Sentry map reveal

- `Config.MapReveal` (`MapRevealConfig.ts`) holds border color/thickness/alphas, pulse timings and the synthesized chime notes.
- The reveal needs **every** Sentry in the cave (#136): the lifecycle `session` step sets the target to `Level.getInitialSentryCount()` (`SentryReward.beginCave`). The counts per depth are `sentries` in `DepthScalingConfig` (5 / 6 / 9 at Depth 1 / 3 / full size; Depth 1 raised from 4 after the owner play-test, see **Depth scaling**); a tutorial room opts in with `revealsMap`.
- The per-cave count lives in `GameFlow`, never persisted:
  - `beginCave(target)` resets it when a level attaches (lifecycle `session` step); `endCave()` clears it on detach.
  - `CollisionDispatcher`'s `onSentryCollected` fires only for first-time pickups (deduped via `Level.hasSentry`).
  - `SentryReward.onPickup` calls `flow.recordSentryPickup()`, which returns `'ignored'`, `'counted'` or `'completed'` (once per cave).
  - It counts pickups during normal play and while the new cave fades in (`acceptsPickups()`: physics already steps in `revealing`, so a Sentry that bounces into the idle player behind the card is consumed and must count, or a target clamped to the spawned Sentries could become unreachable).
    It ignores them behind the intro, in the old cave during an exit, with no target, or past the target.
- No HUD pips (#136): progress is heard and seen in the world. `SentryReward.onPickup` plays the `sentry` SFX one major-pentatonic step higher per counted pickup (pure `sentryPickupRate`, `Config.Audio.sentryPitch`), ending on the top degree right before the map-reveal chime; the lengthening trail is the visual.
- The trail is data first (ARCH-2a, #155): `Player.trail` is a pure `TrailHistory`, one body position (meters) per physics step plus the trail's length in seconds. A Sentry pickup calls `lengthen()` (`Config.Player.particleTrailMaxAgeIncrement`, capped at `particleTrailMaxAgeCap`) and the particle trail's `maxAge` follows `lengthSeconds`; the emitter still follows the interpolated sprite. Gameplay that needs where the player has been (Echo Flare, #157) reads `pointsWithin`, never the particles.
- On `'completed'`, `MapRevealLayer.reveal` (World owns it) strokes the cave once with `traceContourLoops(level.getContourLoops(), …)`.
  - The input is the rounded contour tessellation: about 5x the old blocky segment count, ~5.8k segments at Depth 6.
  - It is a one-off build, not benchmarked on a tablet: check there if a hitch shows.
  - It draws into two static additive `Graphics` (steady + wider flash) inside `mapRevealContainer`.
  - `mapRevealContainer` is in `worldContainer`, just under `lidarContainer`: it scales with zoom, takes Bloom/CRT, and LIDAR draws on top.
- A growing circle mask makes the wave and is removed when it ends.
  No tiles or lightmap are touched.
- GSAP tweens a proxy object, and `clear()` kills it on level teardown (the lifecycle `levelEffects` detach step).
- SFX `mapReveal` (`public/audio/sfx/mapReveal.mp3`, optional):
  - Until it is loaded, `AudioManager` plays a synthesized three-note sine chime.
  - The chime goes through `Howler.masterGain`, so mute/master volume apply.

## Sentry Echoes (Modes drawer modifier)

- On by default since #139 (PLAY-2; `ModeSettingsData.sentryEchoes`, one `Config.Intro.modes` row), so Sentries read as moving sonar in default play; players can switch it off in the Modes drawer, which clears the live pings at once.
- When a Sentry hits a wall, `CollisionDispatcher`'s `sentryHitWall` handler passes the contact point and the Sentry's centre to `World.onSentryHitWall`, which queues it on `EdgeRevealLayer` while the mode is on. The handler runs inside the physics step, so the hit is only recorded there; the layer finds the wall and traces it in `update()`.
- Pure `lidar/EdgeReveal`:
  - `nearestEdge`: the wall edge nearest the contact point, by a grid query, not Planck's chain child index, since `loopsToVertexRings` may drop vertices.
  - `wallRunRanges`: the continuous wall the Sentry hit. It follows the loop both ways for up to `LidarConfig.sentryEcho.reach` (3 m), stops early at an outside corner (where the wall turns away from the Sentry's centre, LIDAR's silhouette rule), and carries on round inside corners, pockets and staircase diagonals. A stop lands on an edge boundary: at most one ~0.16 m chord past the exact silhouette on a rounded corner. The run is split where it crosses the loop's start.
  - `shouldMerge`: drops a hit near a ping that is still young. A Sentry grazing a wall fires a begin-contact for every chain edge it crosses.
  - `pingAlpha`: a short hold, then a linear fade.
- A ping is a fading glow in the Sentry light's purple (a 0.3 s hold, then a 1.8 s fade). It never touches LIDAR coverage, so it never maps the cave. At most `maxPings` are live; beyond that the oldest is dropped.
- It is visible in masked play, like LIDAR (rendering-and-input.md). `?debug` counts the live pings (`echoes N` on the LIDAR counter line).
- Cleared on every level teardown (the lifecycle `levelEffects` detach step).

## Wander Mode (Modes drawer, PLAY-1, #139)

- The pressure-free mode (`ModeSettingsData.wander`, off by default; one `Config.Intro.modes` row). Procedural caves are built without their Stalkers (`withoutStalkers`: the same seed and every other draw, so a seed still names the same cave), the player light never fades (`CaveSession.lightFadeRate()` returns 0, like tutorial rooms), and caves keep the normal zoom instead of `HardcoreConfig.startZoom` (`ModeSettings.zoomsIn`). The mask stays on: Wander Mode is not Full Sight.
- With no Stalkers and no fade nothing can put the light out, so it has no light-out card set (owner, 2026-12-10).
- Switched mid-cave (title or pause screen): on, the live cave's Stalkers leave quietly (`Level.removeStalkers()`: no burst, reveal or clear reward) and the fade stops (`Player.setLightFade`); off, the fade restarts and Stalkers return from the next cave. Tutorial rooms keep their Stalkers.

## Contacts during transitions

Physics keeps stepping through every phase but the intro (`boot`, `menu`), so each `CONTACT_RULES` handler counts only where its gate in `ContactRouting.CONTACT_GATES` is open (`contactGateOpen`, checked by `CollisionDispatcher` before the handler runs; the phase table is pinned in `ContactRouting.test.ts`):

| Gate | Handlers | Counts in |
|---|---|---|
| `always` | `exitReached` (`GameFlow.requestExit()` accepts it in `playing` only), `sentryHitWall` (Sentry Echoes pings: visual, hidden by the cover) | every phase |
| `gameplay` | `playerHitWall` (bump SFX), `stalkerTouch` (the sting and its re-check) | `playing` (`GameFlow.acceptsGameplayEvents()`) |
| `pickups` | `sentryPickup`, `torchPickup`, `switchPressed` | `playing` and `revealing` (`GameFlow.acceptsPickups()`) |

So nothing behind the exit or light-out card (`exitPending`, `deathPending`, `covering`, `covered`) unlocks a gate, picks anything up or plays a pickup, bump or sting sound through the death silence; a refused Sentry or torch stays in the old cave, which is torn down. The new cave fading in (`revealing`) takes pickups and switches, because a begin-contact refused there would not fire again until the bodies separate; it takes no stings or bumps (the Stalkers' AI is off until `playing` too).

## Stalker

A dark hunter: no light of its own (except the neon Watcher and Maw looks, below), slower than the player (5 vs 7 m/s: `Config.Stalker.speed.hunt` 3.5 times `pursuitSpeedScale` 5 / 3.5, #206, owner pick 2026-12-12; the `?debug` DEBUG-row `Stalker speed new|old` button plays the old 3.5 live), killed by LIDAR. Tuning: `Config.Stalker` (`StalkerConfig.ts`); look and body: `EntitiesConfig.Stalker` from `src/config/entities/stalker.json`, the red-black Void (owner's pick, 2026-12-11, #197): the Sentry Void maw (#187) recoloured, `sentry_void.png` tinted `#d0102a` with `StalkerVoidMaw` (`SentryVoidMaw` with a red-to-black tint) drawn under the body inside the masked group. Other looks sit beside it as `stalker.<name>.json` (`StalkerLooks`, picked with `?debug&stalker=<name>` or the `?debug` Stalker look button, which reloads): `default` is the original crimson disc (`0xff0040`; pure red failed the skin ΔE test against Ember); `watcher` and `maw` are the neon vector looks (`watcher_vector.png` + `WatcherPulse`, `maw_vector.png` + `MawSparks`, `scripts/neon-art.py`). Every look keeps the same body (0.35 m circle, so `Config.Stalker.radius` and LIDAR hits are unchanged) (`StalkerLookFiles.test.ts`). Light exception (owner's choice, 2026-12-11): `stalker.json` and the original stay lightless, while Watcher and Maw carry a dim red `DynamicLight`, one per Stalker, budgeted in `configInvariants.test.ts`. To adopt another, copy it over `stalker.json`.

- **Placement:** none at Depth 1 (the OG cave is unchanged), then 1 / 2 / 3 / 3 / 4 at Depths 2-6, and one more every 3 depths past that up to 6 (5 from Depth 9, 6 from Depth 12; `DepthScalingConfig`, #100). The last RNG draw in `LevelBlueprint`, after the Sentries, so every earlier position is unchanged; each Stalker is at least `minDistanceBetweenPlayerSpawnAndStalker` (Standard 24 m, scaled with the cave, never under `STALKER_SPAWN_FLOOR` 21 m) from the spawn, and a draw with no tile that far is skipped. The gated squares around exits are out of the pool, so a Stalker never starts behind a closed gate (`LevelBlueprint.test.ts`). Tutorial Rooms 4 and 5 have one each (#256); the ASCII legend has `K`.
- **Navigation:** `Level` keeps the blueprint map as a pure `NavGrid`: breadth-first distance fields (8-connected, no corner cutting, out of bounds is wall) cached per target tile and shared by every Stalker. Gate tiles are blocked at build and unblocked in `Level.onSwitchPressed`, so a Stalker routes round closed gates and holds rather than ramming one. `NavGrid.steerTarget` looks a few path tiles ahead and aims at the farthest tile centre in a clear line (tile walk plus side rays against the rounded walls).
- **Senses** (`StalkerBrain`, pure, swappable strategy):
  - `senses` (default): wanders slowly (seeded `RandomGenerator` per Stalker, never Math.random) until it sees the player (a clear wall raycast within 12 m) or hears a LIDAR pulse fired within 20 m. Then it hunts the last known spot (the player, or the pulse's origin), holds there (`search`) if the player is gone, and gives up after 6 s without contact.
  - `alwaysKnows`: hunts the live player position all the time. The `?debug` DEBUG-row `Stalker senses|always` button swaps every Stalker live.
  - The AI runs only while `LevelContext.isGameplayActive()` (`playing`): physics also steps for ~1.8 s behind the exit card and while a new cave fades in, so it gets no head start.
  - Stuck (it wants to move but barely does for 0.5 s): look-ahead drops to one tile.
- **Touch:** the sting (`Player.onPickup` Stalker case: light −2 m and flicker, `sting` SFX) plus the camera shake (`onPlayerStung`), only in `playing`. Since #255 (playtest 2026-12-13: the sting read as too minimal) it also throws the player away from the Stalker (`Player.knockBackFrom`, set on the next physics step, `Config.GameFeel.Sting.knockback`: 6 m/s, steering ignored for 0.22 s so a held key or pointer can't re-aim it at once), pops the orb (`Sting.pop`) and kicks the color drain (below). It then retreats for 1.5 s, so one touch is one sting. A Stalker still pressed against the player when the retreat ends (pinned in a dead end, so Planck's begin-contact never fires again) stings again: after every physics step `CollisionDispatcher.recheckTouches()` walks the player's touching contacts (pure `forEachTouching`) and offers each Stalker another sting, which `StalkerBrain.touched()` refuses while it backs off. The third sting puts the light out (light as health).
- **LIDAR hits:** `LidarManager.onPulseFront` reports the live front of the current pulse once per frame (also on the frame it reaches its max radius) to `Level.onPulseFront`. Each Stalker's `PulseFrontTracker` decides once per pulse, the first frame the front's disc reaches it (so it can't slip through by moving toward the origin): rock shields it only when it hides the Stalker's whole near side from the origin (pure `pulseReachesDisc`: three `raycastWalls` rays to the disc's near surface, at its centre line and ±70% of its radius across, so a Stalker half-exposed round a corner is hit), otherwise it loses one of 3 HP, is stunned for 0.6 s, knocked away from the origin and starts hunting the shooter's spot.
- **Hit look** (#184, `Config.Stalker.hitFx`, curves in the pure `StalkerFx`): the body punches out (`hitPunch`); the halo flares out (`hitFx.haloPunch`) and stutters with it, then stays dimmer and sputters for every HP lost (`woundGlow`, deterministic: it hashes the time). Round 3 (owner: a glitch shake, distorted by the attack): for 0.75 s the body jumps, stretches, tears into horizontal slices shifted sideways (`sliceShift`, bands of its own texture) and splits into additive red / cyan edge rings on fast cuts (`hitGlitch`, `hitFx.glitch`), the halo jumping with it; round 4 cut the white flash to a 0.06 s blink (`hitFx.flashSeconds`), since it drowned the glitch out; then a wounded Stalker tics now and then, more often per wound (`woundGlitch`). Only the Stalker is distorted: the camera shake stays the sting's. A small core flash (`StalkerFxLayer.hitFlash`) marks the hit. `Level` throws `StalkerHitSparks` away from the pulse origin (`awayAngleDegrees` → `emitAngle`) plus the small `StalkerHitBurst`, and `StalkerFxLayer` leaves an afterimage (the silhouette in the halo's red, swelling as it fades), all in the unmasked `StageLayers.fxContainer` (over the entities, outside the masked group), so a hit reads outside the player light too. No ring on a hit (owner, 2026-12-11).
- **Death look** (#184, `Config.Stalker.deathFx`): the body goes at once (no sting can land) and a husk collapses for 0.18 s, whitening as its halo inhales (`collapseAt`, `stalkerHit` sound); then the burst lands: `stalkerDeath`, a core flash (`flashAt`), `StalkerShards` thrown away from the pulse, `StalkerBurst`, drifting `StalkerEmbers`, the two rings and the reveal below, and a floor scorch (`scorchAt`, 4 s, in the masked `preEntitiesContainer`: only in the light). The cave's last Stalker fires the clear reward (Ascendant, #207) with the burst. `StalkerFxLayer` is stepped in `Level.update` and destroyed with the level (a pending burst never fires after teardown).
- **`?debug` Stalker buttons** (#184 play-tests): Spawn Stalker (3.5 m from the player in open cave), Hit Stalker and Kill Stalker (the nearest one, as if a pulse came from the player; `Level.debugStalker`).
- **Death reveal:** with the burst it draws a ring growing to 6 m and calls `LidarManager.revealArea()`: every wall within 6 m of the death point, through rock, is mapped as LIDAR coverage by its own wavefront at 12 m/s (`edgesInCircle` + `revealStretches` in `EdgeReveal`). It is stroked on `Config.Stalker.revealGradient` (#123): the glow's bloom red at full opacity at the centre, easing to a dim blood red at 30% at the radius (`sampleRevealGradient`, per wall point by its distance from the centre). Coverage keeps the first color, so only wall no pulse had revealed yet glows red; walls the killing pulse already lit keep their LIDAR color.
- **Clear reward: the Ascendant look** (#207, replacing #204's border reveal; owner idea 2026-12-12): in every mode, killing the last Stalker of a cave that had any (`LevelOptions.onStalkersCleared`, fired once) empowers the player's orb for the rest of that cave, a look only. `CaveSession` calls `Player.ascend()`: the orb takes `player.ascendant.json` (a named look beside `player.json`, editable in the entity editor; read by `AscendantConfig`): its texture (`player_ascendant.png`, a core and a halo ring, drawn by `scripts/ascendant-art.py`) and pale cyan tint (owner, 2026-12-12: cyan with accents), its light colours (cyan to periwinkle) and quicker flicker and color timings through `Light.restyle()` (never the base radius: that is the player's health), the light grows to `AscendantConfig.lightScale` 1.8x its drawn radius (`Light.scaleRadiusTo()`, its own channel over health, stings and guttering; owner 2026-12-12: "much bigger", so masked play sees further once ascended), its LIDAR pulses take `AscendantConfig.sonar` (a `LidarPulseStyle` passed through `SpawnEnv.fireLidar` → `LidarManager.fire`: pale gold, ice cyan, azure and indigo stops, a thicker front and two trailing echo arcs; walls it reveals keep those colours; the scan, coverage and Stalker hits are unchanged), and its trail `AscendantTrail` (additive rings, white through cyan and azure to indigo; the old trail's particles finish, and Sentries still lengthen it). `AscendantMotes` sparks (white with a pale gold accent, cooling to azure) orbit the orb and curl upward beside the trail, and the moment itself plays `AscendantRing` and `AscendantBurst` with the `mapReveal` chime. The skin no longer applies once ascended; a new cave or a light-out restart builds a plain orb. In masked play the camera still eases out to `Config.Hardcore.clearZoom` 1.3 (`CameraManager.zoomOutTo`: never pulls a wider view in). The `?debug` Ascend button previews it without the hunt. Switching on Full Sight and Wander after the clear is #208 (v0.9.0).
- **Glow** (#122): an additive crimson halo (`Config.Stalker.glow`, the soft circle texture, 3.6 m) under the body in the same container, so masked play masks it with the body. It is not a `Light` (no wall lighting, no light budget: the Stalker stays a dark hunter). The pure `StalkerGlow` breathes it (a quick rise and a slow fall, phase from the spawn point, no Math.random): faint in the calm band while it idles or backs off, brighter and quicker in the hunt band while it hunts or searches (eased over 0.35 s), full while stunned. Its tint is a shade lighter than the body's crimson (whose lightness, exactly 0.5, never crosses the bloom threshold), so near a hunting breath's peak its heart crosses the threshold and the bloom bleeds red. `Stalker` destroys the halo with itself.
- **SFX:** `stalkerHit` and `stalkerDeath` are optional files (silent until they exist; the `?debug` audio line lists them as missing); the touch plays `sting`.
- **`?debug`:** the cave line shows `K<n>`; a state line lists the strategy and each Stalker's mode and hits left.

## Light as health

The player's light is their health: when it goes out, the cave restarts.

- **Health** is the pure `PlayerHealth` on `Player` (`Player.health`; ARCH-7, #155): the light radius in meters and the stings taken. Stings (`sting`), torches (`heal`), the fade (`fade`) and the snuff (`snuff`) change it there; `Player` then drives its light toward `health.radius`, whose `options.baseRadius` (a per-player copy: a shared object would carry the damage into every later cave) mirrors it as the target its tweens head for. The drawn `light.radius` follows (spawn jitter, the hit flicker and the torch overshoot are cosmetic). `Player.lightHealth()` / `Player.isLightOut()` read it; the rules are pure helpers in `LightHealth`. New damage or healing (acoustic surfaces, water; #157) goes through `PlayerHealth`, never the light.
- **Stings** (a Stalker's touch): the third puts the light out (`Config.Player.stingsToFadeOut`), however many torches grew it, so the number of touches a player survives never depends on the light's size. The first two cost `lightRadiusDecrement` (2 m) but never take it below `stingFloorRadius` (1.5 m, above the out radius), and never raise a light the fade already took lower (pure `LightHealth.stungRadius`). `Player.stingsTaken()` counts them; a restart builds a new Player, so the count starts again with each light. Torches heal 2 m up to `maxLightRadius` (20) but give no sting back. The fade can still put the light out on its own.
- **Fade:** `Config.Player.lightFade.perSecond` (0.05 m/s: a fresh 7 m light lasts 120 s without torches), applied by `PlayerHealth.fade()` in `Player.fixedUpdate`, then mirrored by `DynamicLight.fadeBaseRadiusTo()`, only while `LevelContext.isGameplayActive()` (`playing`: never behind the exit card, the intro or the restart card). Tutorial rooms use `tutorialPerSecond` (0), except the last one (`fades`, #256). World resolves the rate per level and passes it down (`LevelOptions` → `SpawnEnv` → Player).
- **Low-light warning:** below `Config.GameFeel.LowLight.threshold` (2 m) the light gutters, more often and deeper toward out (deepest at `lightOutRadius`, so the last seconds read as a dying flame) (pure `LowLight.stepLowLight`, once per frame in `Player.update`): irregular, deterministic dips (three incommensurate sines, gated by how low the light is) applied through `Light.setGutter()` (multipliers, not tweens: the alpha dips up to 60%, the radius a third of that). No screen-edge vignette, by choice.
- **Critical light: the color drain** (#255, playtest 2026-12-13: a fresh-eyes tester died several times thinking it was a bug): below `Config.GameFeel.LightDrain.startRadius` (3.2 m: after two stings from a fresh 7 m light, or a long fade) the whole picture drains toward grey and dims, a smoothstep that is full at `lightOutRadius`, eased so it creeps (pure `LightDrain`, stepped per frame in World, written to `BloomCrtFilter`'s `uDrain` through `PostFx.setDrain`; after the bloom combine, before the CRT). A sting adds a short kick on top (`stingKick`), so the drop reads at the hit even with plenty of light left. The light-out card covers a fully drained picture; the level swap resets it. A skin with both bloom and CRT off has no world filter, so no drain. The `?debug` Sting me button stings the player as if a Stalker touched it from just ahead (knockback, pop, light cost, shake, drain), for play-testing without a hunt.
- **Light out** (`LightHealth.lightIsOut`: at most `Config.Player.lightOutRadius`, 1 m) is judged once per frame after the physics steps (`CaveSession.checkLightOut()`), so the fade (inside the steps) and hits (inside contacts) are one check, and an exit taken in the same frame wins. A light that is out stays out: a torch no longer relights it. The out radius is the orb (0.48 m) plus a margin on purpose: the light's gradient barely shows past the orb below about 0.6 m, so a lower threshold left the light looking gone for about 12 s before the run ended (#160). When World accepts the light-out, `Player.snuffLight()` shrinks what is left to nothing over `lightOutSnuffDuration` (0.5 s) while the card fades in.
- **Restart:** `GameFlow.requestDeath()` → the light-out card (a negative aphorism, see ui-and-flow.md) → the same cave rebuilds (same seed and depth; a tutorial room stays the same room) with everything reset. Nothing is recorded. Sequence: ui-and-flow.md, Level transitions. Optional SFX `lightOut`.
- `?debug`: the player line ends with `light X.X m  stung N`.
- Visuals at 0: the drawn radius is clamped at 0 (a negative radius would flip the visibility polygon and mirror the sprite); in masked play the entity mask then covers everything but the unmasked layers (checked frame by frame in a headless run: no unmasked flash).

## Game feel (gate/pickup juice)

- `Config.GameFeel` (`GameFeelConfig.ts`) holds durations/intensities.
- Burst looks (counts, colors, speeds, lifetimes) live in their particle files, `src/config/particles/GateDissolve.json`, `GateFlash.json`, `ExitRing.json`, `ExitBurst.json`, `TorchBurst.json`, `StalkerBurst.json` (see Particle effect files below).

### One-shot bursts

- `ParticleEffectOptions.burstCount` makes `play()` emit that many particles at once and stop emitting.
- Call `ParticleEffectManager.playBurst(container, type, positionPx, tint?, emitAngle?)`.
  - The template is rebuilt from config each call, so a `tint` never leaks; an `emitAngle` (degrees, counter-clockwise on screen) aims that play only.
  - There is an optional per-type `maxPoolSize`; it warns once when full.
- Bursts go in `postEntitiesContainer`.

### Sentry looks (#187)

- A Sentry's look is its entity look file (#191 format): `src/config/entities/sentry.json` is the default look normal play uses, kept exactly as the entity editor writes it (the violet disc and `SentryTrail`; owner, 2026-12-11). Alternative look files: `sentry.nebula.json` (Nebula, the owner's favourite: the disc as a hot core in a swirling purple-magenta `SentryNebula` cloud), `sentry.shard.json` (Shard: a turning seven-spike crystal, magenta glare, `SentryShardEmbers`) and `sentry.void.json` (Void: black maw, violet rim, `SentryVoidMaw` wisps drawn in) are loaded by `SentryLooksConfig`; to adopt one, copy it over sentry.json (or edit sentry.json in the entity editor).
- Neon vector art for the Stalker looks (owner, 2026-12-11; the looks themselves are Stalker look files): `watcher_vector` / `maw_vector` frames, `neon_spark` / `neon_ring` particle frames (all drawn by `scripts/neon-art.py`; the bloom supplies the glow) and the `WatcherPulse` / `MawSparks` presets.
- `?debug&sentry=<name>` builds that look (`DebugFlags.sentryLook`, names in pure `SentryLookNames`); the `?debug` Sentry button reloads with the next one.
- The body is the silhouette: polygon pieces (the shard is a convex core plus one triangle per spike) drawn and outlined by `scripts/sentry-art.py`, which also draws the grey frames the tint colours. A non-circle Sentry spawns at a random angle with a little spin, capped at 3x (bounces can add spin). Count, pickup and reveal are unchanged.

### Particle curves (#188)

- A particle property can change over its life along a curve instead of a straight start / end line: `alpha`, `scaleX`, `scaleY`, `speed`, `rotation` (degrees turned) take a `Curve`, `tint` a `ColorCurve` (pure, `particles/Curve.ts`).
  - Build one with `curve({ t, v, ease }, ...)`: `t` 0 at birth to 1 at death; `ease` is a CSS cubic-bezier `[x1, y1, x2, y2]` (or an `Ease` preset) from that key to the next, linear when left out. `colorCurve({ t, color, ease }, ...)` is the color version.
  - A curve wins over its start / end pair; its `*Variance` (`alphaVariance`, `scaleVariance` for both axes, `speedVariance`, `tintVariance`, `rotationVariance`) multiplies the whole curve per particle. Pairs still work and mean a straight line, so older presets look the same.
  - A curve can also be written as plain data, just its keys (`alpha: [{ t: 0, v: 0, ease: 'outQuart' }, { t: 1, v: 1 }]`, colours as `'#rrggbb'`, eases as an `Ease` name or control points): `resolveCurve` / `resolveColorCurve` build it on first use and cache it, so hand-edited or editor-written configs need no code.
  - Curves are built once and evaluated per frame without allocating (a small lookup table per eased segment).
- Also in `ParticleOptions`: `spawnRotation` (random degrees at birth), `spawn` (born on a disc or ring around the emitter, heading `emit`, `outward`, `inward` or `tangent`), and `endDirection` may be left out (the particle keeps its heading).
- `particleReach` (culling) counts a curve's largest value, overshoot included, and the spawn radius.
- The particle editor (`/particles.html`, below) edits curves on a graph.
- `removeAllEffects()` *returns pooled effects to the pool* (not destroy), so exiting mid-burst can't eat pool slots.

### Particle effect files and the editor (#192)

- Every effect is one hand-editable JSON file, `src/config/particles/<Name>.json` (format: `ParticleEffectData`, pure `particles/ParticleEffectData.ts`). It is `ParticleEffectOptions` as plain data: `texture` is a short name (`ringSoft`, a key of `SpritesheetConfig.Textures.Particles`), colours are `"#rrggbb"`, curves are key lists (above), sizes are literal px, and an optional `note` is free text the game ignores.
- `ParticleEffectsConfig` bundles the files (Vite's import.meta.glob) and builds the options with `toEffectOptions()`; `ParticleEffectsConfig[name]` works as before. The names the game plays are `PARTICLE_EFFECT_TYPES` (`particles/types.ts`): every one needs a file and must be played by game code, and every `SpritesheetConfig.Textures.Particles` frame must be drawn by one of them or by game code (`ParticleEffectsConfig.test.ts`, AGENT-6: knip can't see names held in JSON or string lists, so two preview-only presets (Explosion, BlueFlame) and an unused ring frame went unnoticed). A new effect is a new file plus its name there; a draft file outside the list is fine (the editor marks it "not used in game yet").
- `validateParticleEffect()` names a hand edit's mistakes (unknown field, bad color, ease or key); a bad file throws at load and fails `ParticleEffectsConfig.test.ts`, which also checks each file is laid out the way the editor writes it (`formatJson(orderEffect(...))`, so a Save makes a small diff).
- **Editor:** `/particles.html` (`npm run dev`, or the deployed site), `?effect=<Name>` opens one. It previews with the game's own `ParticleEffect`, spritesheet, Bloom + CRT (`PostFx`) and masked-play zoom; the emitter can stand still, orbit, sweep or follow the pointer. Emitter and particle fields are form rows; each curve is a graph (drag keys, double-click adds, right-click removes, Shift snaps); the blend from a key to the next is a cubic bezier with two draggable handles or a preset (`EaseEditor`); tint is a gradient with color stops you drag along it, an inline color picker (`ColorPicker`: the browser's own popup closed on the first drag) and the same bezier blend; the file's JSON sits beside it and applies as you type once it is valid.
  - A start / end pair stays a pair while it is a straight line, and becomes a curve (its start variance carried over) once it bends (pure `EditorModel`). The player trail's tint is replaced by the skin in game (`Player.applySkin`, which also drops a tint curve), and a gate pair's color replaces `GateDissolve`'s.
  - Save (dev server only: `scripts/editorSave.mjs`, `POST /__editor/save` with `{ path, content }`, `.json` under `src/config/` only) writes the file into the repo; Copy JSON and Download work anywhere, Load opens a file. Unsaved edits survive a reload (localStorage) until saved or reverted.
  - `mountParticleEditor(host, { effects, initial, onChange, embedded })` (`particleEffectPreviewer/ParticleEditor.ts`) mounts the whole editor in any element, for the entity editor.

### Wiring

- Gate dissolve: `Level.onSwitchPressed` (tint = `Gate.color` lightened; no shake). Each tile plays `GateFlash` (a flare that shrinks away) and `GateDissolve` (sparks), and one LIDAR ring in the pair's color sweeps from the group's centre past its farthest gate, so the opening reads in masked play too (`Config.GameFeel.GateDissolve`, #200).
- Exit arrival: when `GameFlow.requestExit()` accepts the contact, `CollisionDispatcher` plays `ExitRing` and `ExitBurst` at the exit (`Config.GameFeel.ExitArrival`, #200), in their files' green-to-aqua, before the card covers the cave.
- Torch bursts: `CollisionDispatcher.playPickupBurst` at the body position.
- Sentry pickups: no outward burst (washed out by the player's core in playtesting); the inward `SentryImplosion` instead (Micro-life, below).
- `onPlayerStung` (a Stalker's touch) → `World` → `CameraManager.shake()`.

### Light channels

- `Light.tweenables` also has `radiusMul`/`alphaMul` (default 1, multiplied in `Light.update`) for transient effects.
- `DynamicLight.flickerSting()` uses them, so it never fights the base-radius tween (`radius`) or the endless flicker loop (`alpha`).
- `Light.breatheRadius()` (torches, #154) uses `radiusMul` too; only the player light stutters, so they never meet.
- `DynamicLight.pulseBaseRadius()` (Torch) is an overshoot timeline in the same `changeRadiusTween` slot as plain radius changes.
  Targets come from `options.baseRadius`, so rapid pickups can't drift.
- `DynamicLight.fadeBaseRadiusTo()` (light as health) lowers `options.baseRadius` to the faded health and scales the drawn radius by the same ratio, with no tween; while a hit or torch tween runs, GSAP sets the drawn radius each tick, so the two never fight.

### Micro-life (#154)

Small signs of life, each kept only while it reads (audit 8.1: dark stays dark, no new full-screen pass). Looks are particle files, tunables `Config.GameFeel.MicroLife`. Owner play-test 2026-12-11 kept torch breathing, dust, sparks, stretch and the implosion; dropped the torch ember (nothing is left after a pickup) and the contour drips (LIDAR glints at rock corners).
- **Torches (JUICE-8):** `Light.breatheRadius()` breathes each torch's radius down by up to 7% in random swells on `radiusMul` (only ever below 1: the static polygon was cast at full radius).
- **Motes (JUICE-9):** in every mode, specks that fill the whole cave and stay where they are when the camera leaves. `scatterMotes` (pure, `level/MoteScatter`) gives each a home on an open tile from its own `<seed>/motes` generator, so caves don't change; `MoteLayer` is one point-list mesh whose vertex shader works out the drift and reads the lightmap once per mote, so motes in the dark cost no pixels. They take the color of the light they float in. Homes keep `MotesConfig.wallClearance` from the rock, which is more than they can drift. They replaced a small dust effect around the player, where a drift with the orb's wake and the LIDAR front was tried and dropped (owner, 2026-12-11). **Collecting:** the orb draws in motes within `MotesConfig.pullReach` 2.2 m (at most 60% of the player's light radius, so some always stay in view) that it has a clear line to, and one that touches it sinks to its center, shrinking, and stays gone for that cave (a light-out restart brings them all back). `MoteField` (pure) moves them, only while the game is being played, and `MoteLayer` uploads the positions again only on frames when some moved. They are atmosphere only: no sound, reward or HUD, and nothing depends on collecting them (owner, 2026-12-30). The `?debug` panel shows the share collected, and its Motes button turns them off. **Stirring:** the passing orb nudges the motes just outside its pull, away from itself and a little along its way; they coast on, curl and come to rest (`MoteWake`, pure: every mote has its own velocity). Nothing past `MotesConfig.wake.width` 1.8 m beyond the pull moves, nor anything behind rock. An earlier version moved the air itself, with big swirls beside the path: the whole area shifted like one sheet, which looked unnatural (owner, 2026-12-30). The pull is a balance picked by play-test: without stirring, 1.8 m was too weak; with it, 2.7 m left too few motes to show the wake (owner, 2026-12-30). **Sonar waves:** a LIDAR pulse, a Stalker's death burst and the ascension each send a wave through the motes (`Level.startMoteWave` → `MoteWaves`, pure; tuning `MotesConfig.waves`). As the front passes a mote it kicks it, and `MoteWake` turns the kick into a tight swirl that calms in about a second near where it began: a plain outward push emptied the air around an orb that kept pulsing. Rock shelters motes, and those the orb is drawing in are left to it. A Stalker's death also makes the motes it passes shine dim red for a moment, in the dark and in masked play too, since Stalkers give no light to see the motes by (owner, 2026-12-31); that glow ignores rock, like the death reveal. Sentry Echoes send no wave: they are wall flashes, and too frequent for the motes to settle. The `?debug` Waves button (off / soft / strong) is for picking the strength.
- **Squash and sparks (JUICE-11):** the orb stretches up to 5% along its velocity (`Player.applyStretch`); a wall hit of 2.5 m/s or more into the wall throws four `BumpSparks` along the wall the way the player slid (back off the wall when head-on).
- **Sentry implosion (JUICE-12):** five violet `SentryImplosion` motes pulled from 1.8 m into the orb over 0.22 s; the effect follows the orb (`Player.followImplosion`).

### Small touches (#143)

Zero-cost touches, tunables in `Config.GameFeel` (`StalkerPresence`, `DepthTint`, `Haptics`); each stays only while it reads (owner play-test 2026-12-12: grain and tint kept; the luminous menu cursor, JUICE-16, dropped as not needed).
- **Stalker presence (JUICE-4):** the CRT grain thickens as the nearest Stalker closes in, through the existing `noise` uniform (`PostFx.setNoiseBoost`, no new uniform or pass). `Level.nearestStalkerDistance()` (straight line, through rock) → pure `StalkerPresence` (smoothstep from 10 m to 2.5 m, eased over 0.9 s so it creeps) → at most +0.03 on the skin's 0.087 (`configInvariants.test.ts` caps it at 0.035). Only while `GameFlow.acceptsGameplayEvents()`: it eases out under the menu and the cards.
- **Depth-band tint (JUICE-13):** the player light cools a little per depth band (pure `DepthTint`: red and green scaled from depth 4, 7 and 10; a 0xff channel is never touched, so `HardcoreMask.lightmapPeak` holds). `CaveSession.build` calls `Player.setDepth`, which goes through `Light.setColors` like a skin change; depth 1 to 3 and tutorial rooms keep the plain color (so the OG image is unchanged), and the Ascendant look keeps its own. The guardrails check the full channel and the skin ΔE for every band.
- **Haptics (JUICE-17):** see docs/rendering-and-input.md (Gamepad support).

### Camera shake convention

- It is a screen-px offset layered on `worldContainer` *after* zoom/follow/clamp.
  - `updateCamera` strips last frame's offset first, so soft-follow and clamping never see it.
  - `counteractWorldTransform()` runs after, so the lightmap stays pinned.
- It is frame-driven (no GSAP) and restarts rather than stacks.
- Keep `frequencyHz` low (~20): at 60fps anything near 40Hz+ aliases into almost no visible motion.
- It is skipped when `GameFeel.Sting.shake.enabled` is false or `prefers-reduced-motion: reduce`.
- `CameraManager.detach()` (the lifecycle `camera` step) calls `clearShake()`, so no offset carries into the next cave.
- Only negative hits (a Stalker's touch) shake, through the one `onPlayerStung` call site (`architecture.test.ts`); never add shake to gate unlocks.
