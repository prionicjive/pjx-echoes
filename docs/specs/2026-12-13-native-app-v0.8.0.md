# Native app path for v0.8.0 (#217), 2026-12-13

Spec for the v0.8.0 release (#217, "a release just for that"). The owner asked, before committing to Tauri, whether any
other language, framework or library keeps a shareable web build while giving real benefits from a dedicated binary
on some platforms, more than a wrapped web app. This doc answers that, recommends a path, and specs it. Nothing here
is built yet; the issue and milestone keep their Tauri wording until the owner picks.

## What Echoes is today

- About 37k lines of TypeScript (`src/`, tests included): PIXI.js v8 (WebGL, lightmap `RenderTexture`, one
  `BloomCrtFilter`), Planck.js physics at a fixed 60 Hz, GSAP, Howler audio, seeded caves golden-pinned in tests.
- Its own tooling is web pages too: the particle editor, entity editor, sound audition and type specimen.
- Web-only pieces a native build touches: the PWA service worker (`src/sw.ts`, `src/pwa.ts`), `localStorage` saves
  (`SafeStorage`, keys `pjx-echoes:progress:v1`, `:settings:v1`, `:controls:v1`), gamepad rumble through
  `vibrationActuator` (`src/input/Haptics.ts`; absent on Firefox and iOS / iPadOS, and not felt in the #143 play-test,
  #245), audio unlock on first gesture, fullscreen.
- The game is light on the GPU and CPU by native standards: a 2D cave, a few dozen lights, one post-fx pass.

## What a dedicated binary can actually buy Echoes

| Benefit | Needs a native engine? | Notes |
| --- | --- | --- |
| A store page (Steam, itch app), achievements, cloud saves, Steam Input, Steam Deck "Verified" | No | Steamworks has JS bindings for Electron (`steamworks.js`, `steamworks-ffi-node`, which also has an experimental overlay). |
| Identical rendering on every desktop, incl. Linux / Steam Deck | No, but it needs a bundled browser engine | Tauri uses each OS's webview: WebView2, WKWebView and WebKitGTK. Tauri's own docs say WebKitGTK can fall back to a software or slow path for WebGL with no error, and masks the GPU name. The Deck runs Linux. |
| Controller rumble that works, fullscreen without prompts, no audio-unlock tap, offline by default | No | Chromium has `vibrationActuator`; a wrapper can start fullscreen and allow autoplay. |
| Phone haptics on iOS, App Store / Play Store presence | No | Capacitor or Tauri 2 mobile give native haptics plugins. Apple may reject a thin web wrapper (guideline 4.2); a game with native haptics and controller support is a better case but not a guarantee. |
| Much better performance | Only if the game were heavy | Echoes runs at 60 Hz in a browser today; perf work in `docs/performance.md` is about phones and iPads, which a wrapper does not change much. |
| Consoles (Switch, PlayStation, Xbox) | Yes, in practice | Web stacks have no console path. Godot (through porting houses) or Unity do. This is the one benefit only a rewrite buys. |

So almost every real native benefit comes from **native integrations** (Steamworks, haptics, file saves, store
presence), not from the language the game is written in. Consoles are the exception.

## Options compared

| Path | Web build | Native gain | Cost |
| --- | --- | --- | --- |
| **Keep TS / PIXI, Electron on desktop** (recommended) | Unchanged, same source | Bundled Chromium = one renderer everywhere (Win, Mac, Linux, Deck), working pad rumble, mature Steamworks bindings, Steam overlay (experimental) | Days to weeks. Big download (~100+ MB installed), irrelevant on Steam / itch. |
| Keep TS / PIXI, Tauri on desktop (current #217) | Unchanged | Small binaries (~10 MB), Rust side for native code | Days to weeks, then three webviews to test; WebKitGTK WebGL risk lands on Linux and the Deck; Steamworks for Tauri is community-only; Proton runs a Windows build but WebView2 under Proton is fragile. |
| Keep TS / PIXI, Capacitor or Tauri mobile on iOS / Android | Unchanged | Native haptics, App Store / Play Store | Weeks; App Review risk; touch UX work. A later milestone, not v0.8.0. |
| Rewrite in Godot 4 | Yes, but heavier: WebGL2 Compatibility renderer, multi-MB wasm, threads need cross-origin isolation, Safari audio quirks | True native on desktop, mobile, consoles via porters; editor | Months: all 37k lines, the four tool pages, the golden tests and guardrails; GDScript or C# (C# has no web export). |
| Rewrite in Rust + Bevy | Yes (wasm + WebGL2 / WebGPU), big downloads, slow builds | True native, fast | Months and a new language; younger ecosystem, no editor. |
| Defold, Unity, others | Defold: small web builds; Unity: heavy web, licence terms | Native + consoles | Months each, new language and tools. |

## Recommendation

Keep the TypeScript / PIXI game and its web build, and make the v0.8.0 desktop app with **Electron, not Tauri**.

- The reasons to leave the browser are Steam, the Deck and controllers. Electron's bundled Chromium is the only
  wrapper that renders the same on all of them, and its Steamworks story is the most used (many Steam games ship on
  Electron or NW.js).
- Tauri's main win, binary size, does not matter for a game sold through a store, and its Linux webview is the riskiest
  place for a WebGL game.
- A rewrite buys consoles and little else for this game, at months of work that would push 1.0.0 far out. Revisit it
  only if consoles become a goal after 1.0.0.
- Mobile apps (Capacitor or Tauri mobile, both keep this codebase) stay out of v0.8.0, by the scope rule. They fit a
  later milestone once the platform layer below exists.

## v0.8.0 spec (Electron path)

### Scope rule
Unchanged: only the switch and what it strictly needs. No gameplay, look, audio or tuning changes.

### Targets
- Windows x64, macOS (universal: Apple silicon + Intel), Linux x64 (AppImage, and a Steam-runtime build when Steam
  comes). Steam Deck is the Linux build.
- Mobile: not in v0.8.0.

### Distribution
- v0.8.0: GitHub Releases (and optionally itch.io, which needs no fee or review) for the friends and family round.
- Steam: a later decision, after #119. The background music is the old track, which is not royalty-free (owner,
  2026-12-12), so no paid or store release before #232 swaps it.
- Signing: macOS builds need an Apple Developer account ($99/yr) for notarization, or Gatekeeper blocks them; Windows
  builds run unsigned with a SmartScreen warning. Owner decides whether to pay for signing in v0.8.0 or ship unsigned
  to testers first.

### The web build
Keeps shipping at pjx-echoes.vercel.app from the same source and the same `npm run build`. The app is a second
packaging of that build, not a fork.

### Code layout
- `desktop/` (Electron main + preload, `electron-builder` config), built from `dist/`. Nothing under `src/` imports
  Electron.
- A small `src/platform/` seam with a web implementation (today's behaviour) and a desktop one picked at start-up:
  saves, quit, fullscreen, and later Steam hooks. Pure parts tested like the rest.
- The service worker is not registered in the app (files are local); the web build keeps it.
- Security defaults: `contextIsolation` on, `nodeIntegration` off, a minimal preload bridge, local files only.

### Saves
- The app loads from its own origin, so the web build's `localStorage` does not carry over by itself.
- The desktop platform keeps the three `pjx-echoes:*` keys in a JSON file in the app's user-data folder (survives
  updates, and is what Steam Cloud would sync later), through the same `SafeStorage` interface.
- Carry-over from the web: progress is small (`levelsCompleted`, `lastSeed`, two settings records). Options for the
  owner: (a) none, the app starts fresh (it is a beta); (b) a copy / paste progress code on both builds, like the cave
  link. (a) keeps v0.8.0 to the switch alone; (b) would be its own small issue.

### Checks per target (the "plays the same" bar)
Rendering (lightmap, bloom / CRT, LIDAR glow), 60 Hz fixed step, audio start without a tap, music streaming without
the service worker, gamepad incl. rumble (#245), fullscreen and window resize, the `?debug` panel reachable (a debug
menu item or launch flag), Steam Deck in Game Mode with the Deck's controls.

### CI
A GitHub Actions matrix (windows, macos, ubuntu) building the app on tags, artifacts attached to the GitHub release;
`npm run check` unchanged.

### Done when
The app builds for the three desktop targets, plays the same as the web build on each (and on a Deck if one is at
hand), and the owner has play-tested it.

## Owner decisions needed
1. Electron (recommended) or Tauri for v0.8.0, then #217, the milestone and README wording follow.
2. Save carry-over: none (recommended for v0.8.0) or a progress code.
3. Signing in v0.8.0 or unsigned tester builds first.

## Sources (read 2026-12-13)
- Tauri, Linux graphics issues: https://v2.tauri.app/develop/debug/linux-graphics/
- Tauri haptics plugin (mobile): https://v2.tauri.app/plugin/haptics/
- Construct (Scirra) on desktop wrappers, Linux / Deck and Steamworks: https://www.construct.net/en/forum/construct-3/general-discussion-7/refocus-export-direction-183136
- steamworks-ffi-node (Electron, overlay, Deck): https://raw.githubusercontent.com/ArtyProf/steamworks-ffi-node/main/README.md
- steamworks.js: https://www.npmjs.com/package/steamworks.js
- Steam Deck recommendations: https://partner.steamgames.com/doc/steamdeck/recommendations
- Godot web export: https://docs.godotengine.org/en/4.6/tutorials/export/exporting_for_web.html
- Bevy and WebGPU: https://bevy.org/news/bevy-webgpu/
- App Store 4.2 for webview apps: https://takazudo-zudo-tauri.pages.dev/pj/zudo-tauri/docs/mobile/app-store-review-4-2
