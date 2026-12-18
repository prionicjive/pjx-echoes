# pjx-echoes

An exploration game rooted in navigating the unknown and unseen.

[Playable via Vercel](https://pjx-echoes.vercel.app/)

> For Claude Code seeding information, see [CLAUDE.md](CLAUDE.md).

## Features

- **Procedural caves:** seeded maze generation (Drunkard's Walk with cellular-automata smoothing) with smooth, rounded cave walls, so any level is reproducible
- **Progressive depths:** caves start small and grow with each depth until they reach full size (Depth 6)
- **Dynamic lighting:** raycasted occlusion against the rounded wall contours, so you only see what your light reaches
- **LIDAR pulse:** ping from the player and the wave traces every wall it reaches, following curves continuously; revealed walls keep the colour of the first pulse that found them
- **Physics movement:** force-based control via mouse, touch (swipe/flick), keyboard, or gamepad; physics steps at a fixed 60 Hz and drawing is interpolated between steps, so it feels the same at 30-144 Hz; gamepad and mouse each offer a second control scheme (Gamepad Thrust, Mouse Follow) in the Modes drawer
- **Zoom:** pinch or scroll to zoom from 0.6x to 2.0x
- **Progression:** find a switch to open gates and unlock the exit, then descend to the next depth
- **Practice mode:** a short 3-room tutorial sequence that teaches movement, LIDAR, switches, and Sentries
- **Entities:** torches (grow light), sentries (harmless wandering lights you collect to reveal the map), stalkers (dark hunters), gates, switches, and exits
- **Stalker:** a dark enemy with no light that hunts you by sight and by the sound of your LIDAR; its touch stings and its third sting puts your light out, three LIDAR hits kill it, and its death maps the walls around it (from Depth 2)
- **Light as health:** your light is your health. Hits shrink it, torches restore it, and it fades slowly; when it goes out you restart the same cave
- **Sentry map reveal:** collect enough Sentries and the cave's walls stay lit for the rest of that depth
- **HUD:** just mute and title buttons; the depth shows on the pause screen, and Sentry pickups climb in pitch toward the map reveal
- **Look:** one Cool Cyan loadout (the skin picker is gone; a customization screen is planned for 1.1.0), with saved progress
- **Audio:** sound effects and looping music, with a mute toggle (**M**)
- **Visuals:** particle effects, bloom and CRT post-processing, soft-follow camera, and subtle game-feel juice for gates and pickups
- **Installable PWA:** add it to your home screen and play offline
- **Masked by default:** every cave starts zoomed in, and LIDAR persists while everything else is only visible inside your light, which fades out softly at its edge; killing a cave's last Stalker maps the whole cave. **Full Sight** in the **Modes** drawer (title / pause screen) turns the mask off (saved setting)
- **Wander Mode:** a pressure-free **Modes** drawer setting: no Stalkers and a light that never fades, to explore at your own pace
- **Sentry Echoes:** on by default (switch it off in the **Modes** drawer): the wall a Sentry bounces off glows briefly in its purple, so Sentries read as moving sonar
- **Debug mode** (`?debug`): one tappable overlay on any device: live frame timings, counters and game state, A/B toggles (bloom, CRT, bloom resolution, lights, layers) and debug toggles (wall rim, collision markers, contour wireframe, Sentry map reveal, Stalker senses / always, masked play), plus Copy for a pasteable snapshot

## Performance & stability

- **One-pass bloom + CRT** with the bloom blur at half resolution: same look, about 20% faster frames on an iPad 7th gen
- **Lighter lighting and particles:** light masks need no triangulation, lights stay attached between frames, and particles draw without rebuilding the scene: about half the render time per frame on desktop
- **Retained LIDAR glow:** revealed walls are drawn once instead of every frame, so phones stay at 60 fps no matter how many pulses you fire
- **Fast raycasts:** a spatial grid plus off-screen light culling keep lighting and LIDAR scans cheap in full-size caves
- **Mobile fixes:** no more stray lines during the map reveal on some Android phones; held keys and drags release cleanly on focus loss
- **`?debug` overlay:** add `?debug` to the URL on any device for live frame timings and A/B toggles

## Architecture

Cave generation, session flow, raycasting, the LIDAR scan and input mapping are pure TypeScript modules with Vitest coverage and golden pins, kept apart from the PIXI/Planck/GSAP runtime. Guardrail tests check module purity, config invariants, collision tables and that the docs only name code that exists. See [CLAUDE.md](CLAUDE.md) and [docs/](docs/architecture.md).

## Getting Started

**Prerequisites:** [Node.js](https://nodejs.org/) 22 (22.12 or newer; CI uses 22) and npm.

```sh
git clone https://github.com/prionicjive/pjx-echoes.git
cd pjx-echoes
npm install
npm run dev
```

Open http://localhost:5173. To play on another device on your network (e.g. a phone), use `npm run dev -- --host`.

To build for production: `npm run build`. Before opening a PR, run `npm run check` (types, tests, unused-code check, build).

## Roadmap

**Done (v0.3 alphas):** Hardcore Mode, Modes drawer, fixed-timestep physics, Sentry Echoes, Stalker, light as health.

**Done (v0.3 beta):** menus checked on a physical gamepad; rendering performance pass (light masks, particles, the world filter) and code cleanup.

**Done (v0.6.0, tagged 2026-12-11):** stable and polished: every known bug fixed, masked play as the default with a gentler Wander Mode, a quieter intro with one Cool Cyan look, and the performance work. Notes: [docs/release-notes/v0.6.0.md](docs/release-notes/v0.6.0.md).

**v0.7.0 (the true beta):** effects and polish on top of v0.6.0, then a wide playtest with friends and family. Notes: [docs/release-notes/v0.7.0.md](docs/release-notes/v0.7.0.md).
- [x] Cooler Stalker hit and death effects (polish, #184)
- [x] Entity polish pass: look, light, particles and feel for every entity (#200)
- [x] The Ascendant orb after a cave's last Stalker (#207), micro-life (#154), small touches (#143)
- [x] Particle and entity editors, sound audition, type specimen (#192, #191, #211, #189)
- [x] Friends-and-family playtest (round 1, 2026-12-13); its fixes ship in v0.7.1
- [ ] Playtest every feature on phone, tablet and gamepad, then fix what turns up
- [ ] Tune difficulty across Depths 1-6+

**v0.7.1 (playtest fixes):** the music gap at the loop and touch flicks (#252, #253), stings and a failing light you can't miss (#255), exact shadow edges. Notes: [docs/release-notes/v0.7.1.md](docs/release-notes/v0.7.1.md).

**What is left, in four buckets** (owner, 2026-12-17; GitHub labels `bucket: bugs`, `bucket: feel`, `bucket: app`, `bucket: onboarding`; detail in [docs/audits/2026-12-09-backlog.md](docs/audits/2026-12-09-backlog.md)): bugs and functional issues first, then feel and polish, Electron as a true app, and onboarding that explains the game through better practice rooms.

**v0.8.0 (the desktop app release):** Echoes as an Electron app for Windows, macOS and Linux / Steam Deck, and nothing else, so any regression is clearly from the app. The web build stays the first target, for testing, playing and prototyping (#217, spec: docs/specs/2026-12-13-native-app-v0.8.0.md).
- [ ] Echoes as an Electron app, playing the same as the web build
- [ ] Feels like an app, not a page: quit, fullscreen window, no browser leftovers, pause on blur, update notice (#261)

**v0.9.0 (the deep polish release):** every functional bug first, then the engine, shader and asset work behind the final look, sound and type.
- [ ] Fix every functional bug from the beta playtest and the desktop app (#225), after a device pass on phone, tablet, gamepad and the app (#262)
- [ ] Royalty-free music and the audio engine changes (#232)
- [ ] Final art and sound for the Stalker and the light-out card (placeholders today; #96, #97)
- [ ] The chosen UI font on every screen (#189, #233)
- [ ] Post-processing and glow work for the final look (#234)
- [ ] A settings panel: music and effects volume, fullscreen, shake and rumble (#264)
- [ ] Onboarding: a Sentry-free first room, a Sentry room, a Stalker room, practice on first play, and a clearer way to explain the game, then a fresh-eyes playtest (#256, #265, #266, #267)
- [ ] Moved from v0.7.0: one exit sanctuary with switch-opened gates (#148), clearing a cave's Stalkers switches on Full Sight and Wander for that cave (#208), a customizable sonar look (#118), post-processing prototypes (#144, #147, #153)

**1.0.0:** the release, after the beta playtest, the desktop app and the deep polish. Tuning only, in the app.
- [ ] Feel and difficulty from the playtests (#257, #263)
- [ ] Final tuning: audio tones and volume balance (#226), font sizes and spacing (#227), visual effects (#228), colour balance (#230)
- [ ] Licensing audit of text, art, audio, music and dependencies
- [x] Performance pass on older tablets (Hardcore GPU cost: none measurable on the iPad 7th gen since the one-pass lightmap)

**1.1.0:** after the release.
- [ ] New gameplay, moved from v0.7.0 (#157, spec parked): special cave surfaces, active Echo Trail powers (Hush, Echo Flare)
- [ ] Customization screen: ball, light, trail and LIDAR colours, and post-processing switches (spec first)

## Contributing

This is a proprietary project and is not open for outside contributions. Pull requests are not being accepted. Bug reports and feedback are welcome as issues.

## License

All rights reserved. Copyright (c) 2025-2026 Taylor White. No permission is granted to copy, modify, redistribute, or sell the source code or assets without explicit written permission from the copyright holder. See [LICENSE](LICENSE).
