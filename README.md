# pjx-echoes

An exploration game rooted in navigating the unknown and unseen.

[Playable via Vercel](https://pjx-echoes.vercel.app/)

> For Claude Code seeding information, see [CLAUDE.md](CLAUDE.md).

## Features

- **Procedural caves:** seeded maze generation (Drunkard's Walk with cellular-automata smoothing) with smooth, rounded cave walls, so any level is reproducible
- **Progressive depths:** caves start small and grow with each depth until they reach full size (Depth 6)
- **Dynamic lighting:** raycasted occlusion against the rounded wall contours, so you only see what your light reaches
- **LIDAR pulse:** ping from the player to reveal and glow nearby edges
- **Physics movement:** force/impulse-based control via mouse, touch (swipe/flick), keyboard, or gamepad
- **Zoom:** pinch or scroll to zoom from 0.6x to 2.0x
- **Progression:** find a switch to open gates and unlock the exit, then descend to the next depth
- **Practice mode:** a short 3-room tutorial sequence that teaches movement, LIDAR, switches, and Sentries
- **Entities:** torches (grow light), anti pickups (shrink light), sentries (bouncing enemies), gates, switches, and exits
- **Sentry map reveal:** collect enough Sentries and the cave's walls stay lit for the rest of that depth
- **HUD:** minimal depth label, Sentry progress, and mute and title/skins buttons
- **Skins:** cosmetic presets, picked on the intro screen, with saved progress
- **Audio:** sound effects and looping music, with a mute toggle (**M**)
- **Visuals:** particle effects, bloom and CRT post-processing, soft-follow camera, and subtle game-feel juice for gates and pickups
- **Installable PWA:** add it to your home screen and play offline
- **Debug mode:** toggle with `` ` `` for stats; keys `1`-`5` toggle lights, wall rim, collision markers, player-view mode, and contour wireframe

## Getting Started

**Prerequisites:** [Node.js](https://nodejs.org/) (v18 or higher recommended) and npm.

```sh
git clone https://github.com/prionicjive/pjx-echoes.git
cd pjx-echoes
npm install
npm run dev
```

Open http://localhost:5173. To play on another device on your network (e.g. a phone), use `npm run dev -- --host`.

To build for production: `npm run build`.

## Roadmap (v0.3)

- Contour-aware LIDAR overhaul
- Special cave surfaces (new tile types)
- Active Echo Trail powers

## Contributing

This is a proprietary project and is not open for outside contributions. Pull requests are not being accepted. Bug reports and feedback are welcome as issues.

## License

All rights reserved. Copyright (c) 2025-2026 Taylor White. No permission is granted to copy, modify, redistribute, or sell the source code or assets without explicit written permission from the copyright holder. See [LICENSE](LICENSE).
