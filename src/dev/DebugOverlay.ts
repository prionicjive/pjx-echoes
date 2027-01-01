import { UPDATE_PRIORITY } from 'pixi.js';
import type * as PIXI from 'pixi.js';
import { FiltersConfig } from '../config/FiltersConfig.ts';
import type { DebugSetup, DebugToggleKey, DebugToggles, DebugFlags } from '../core/DebugFlags.ts';
import { SENTRY_LOOK_NAMES } from '../config/SentryLookNames.ts';
import { STALKER_LOOK_NAMES } from '../config/StalkerLookNames.ts';
import { LIDAR_PALETTE_NAMES } from '../config/LidarPalettes.ts';
import { TEACH_STYLES } from '../config/OnboardingConfig.ts';
import { UI_FONT_CANDIDATES, UI_FONT_IDS, UI_FONT_STYLE_LABELS, type UiFontId, type UiFontScope } from '../config/UiFontCandidates.ts';
import { parseFamilyParam } from '../config/GoogleFontParam.ts';
import { applyGoogleFontPreview, applyUiFontPreview } from './UiFontPreview.ts';
import type { ModeSettings } from '../storage/ModeSettings.ts';
import { copyHeaderLines, debugStateLines, togglesLine, type DebugStateSample } from './DebugReadout.ts';
import { RollingStats } from './rollingStats';

/**
 * `?debug` overlay: per-stage CPU timings, counters, level-build breakdown, game state and live A/B + debug
 * toggles, as one plain DOM panel driven by buttons only (no hotkeys), so it works the same on desktop, phones and
 * tablets (docs/performance.md). Works in production builds too (not DEV-gated), so it can be used on a deployed preview.
 *
 * Zero cost when the page was not opened with `?debug`: `DebugOverlay.create` returns null (no `DebugToggles`
 * writer), so `DebugOverlay.current` and World's overlay stay null and nothing is allocated, no DOM exists, no
 * interval, ticker callback or GL wrapper is installed. The only residue in normal play is a null check per timed stage.
 *
 * Timing is a lap timer: `beginFrame()` stamps the frame, each `lap(stage)` costs one `performance.now()` and
 * records the time since the previous lap. Percentiles and the readout are computed only by the 4 Hz refresh. The
 * panel is plain DOM (never `PIXI.Text`, which would re-rasterize and skew WebGL timings).
 *
 * The only holder of the `DebugToggles` writer. This module has no top-level `window`/`document` access and imports
 * no Level / Player (`Level` and `LevelFactory` import it, and plain-Node tests import those).
 */

/** Rolling-stat slots. Time stages are ms; `DrawCalls` is a count per frame. */
export const PerfStage = {
    Frame: 0, Input: 1, Physics: 2, Level: 3, Particles: 4, LidarUpdate: 5, Camera: 6, Lights: 7,
    Raycast: 8, LightRender: 9, LidarRender: 10, Render: 11, Unaccounted: 12, DrawCalls: 13,
    Steps: 14, Alpha: 15,
} as const;
const STAGE_COUNT = 16;

/** Level-build buckets (`markBuild`). Map generation and entity placement share the first one. */
export const BuildPhase = { Map: 0, Contours: 1, Physics: 2, Visuals: 3 } as const;

/** Low-rate counters and game state `sampleWorldDebug` (core/WorldDebugProbe) reads off the live game objects when the overlay refreshes (4 Hz). */
export interface DebugSample {
    lightsTotal: number;
    lightsCulled: number;
    lightsDrawn: number;
    glowSegments: number;
    glowPoints: number;
    /** Live Sentry Echoes pings. */
    echoPings: number;
    particlesAlive: number;
    particlesCapacity: number;
    /** Effects off screen last frame, not drawn (#149). */
    effectsCulled: number;
    /** Wall chunks off screen last frame, of all in the cave (#151). */
    wallsCulled: number;
    wallChunks: number;
    effectsActive: number;
    effectsPooled: number;
    entities: number;
    zoom: number;
    viewWidth: number;
    viewHeight: number;
    levelLabel: string;
    state: DebugStateSample;
}

/**
 * What a toggle changed, so World can re-apply just that part: 'filters' -> PostFx, 'geometry' -> the level's wall
 * rim / wireframe, the rest -> StageLayers. Collision markers are read live and Masked goes through `ModeSettings`.
 */
export type OverlayToggle = 'filters' | 'lights' | 'layers' | 'geometry' | 'mapReveal';

export interface DebugOverlayHooks {
    sample: () => DebugSample;
    onToggle: (toggle: OverlayToggle) => void;
    /** Masked button: the persisted setting (Full Sight's inverse), the same `set` path as the Modes drawer (kept in sync both ways). */
    modeSettings: ModeSettings;
    /** Ascend button: puts the Ascendant look (#207) on the current player, as if the cave's last Stalker had died. */
    ascend: () => void;
    /** Sting me button (#255 play-test): a sting on the player as if a Stalker touched it from just ahead. */
    stingPlayer: () => void;
    /** Stalker buttons (#184 play-tests): spawn one near the player, land a hit on the nearest, or kill it. */
    stalker: (action: 'spawn' | 'hit' | 'kill') => void;
    /** Cave link button (#145): a link that opens the live cave on any device (`CaveLink`); null in tutorial rooms. */
    caveLink: () => string | null;
}

/** Diagnostic: hide one layer at a time to see where the GPU time goes. */
const PERF_LAYERS = ['all', 'lightmap', 'walls', 'entities', 'lidar'] as const;
type PerfLayer = typeof PERF_LAYERS[number];
const WINDOW_FRAMES = 120;
const REFRESH_MS = 250;

// Rows of the text table: [stage, label, unit]. Indented labels are sub-lines of the row above them.
// `n` is a whole count, `f` a fraction: under physics, the fixed steps run per frame and the interpolation alpha.
const ROWS: [number, string, 'ms' | 'n' | 'f'][] = [
    [PerfStage.Frame, 'frame', 'ms'],
    [PerfStage.Input, 'input', 'ms'],
    [PerfStage.Physics, 'physics', 'ms'],
    [PerfStage.Steps, ' steps', 'n'],
    [PerfStage.Alpha, ' alpha', 'f'],
    [PerfStage.Level, 'level', 'ms'],
    [PerfStage.Particles, 'particles', 'ms'],
    [PerfStage.LidarUpdate, 'lidar upd', 'ms'],
    [PerfStage.Camera, 'camera', 'ms'],
    [PerfStage.Lights, 'lights', 'ms'],
    [PerfStage.Raycast, ' raycast', 'ms'],
    [PerfStage.LightRender, ' lightmap', 'ms'],
    [PerfStage.LidarRender, 'lidar rnd', 'ms'],
    [PerfStage.Render, 'render*', 'ms'],
    [PerfStage.Unaccounted, 'unacct**', 'ms'],
    [PerfStage.DrawCalls, 'draws', 'n'],
];

const TEXT_COLOR = '#d8ffd8';

export class DebugOverlay {
    /** The active overlay, or null unless the page was opened with `?debug` (set by `create`). */
    static current: DebugOverlay | null = null;

    /** Builds the overlay and makes it `current`, or returns null (touching nothing) without `?debug` (no writer). */
    static create(app: PIXI.Application, debug: DebugSetup, hooks: DebugOverlayHooks): DebugOverlay | null {
        if (!debug.toggles) return null;
        DebugOverlay.current = new DebugOverlay(app, debug.flags, debug.toggles, hooks);
        if (debug.flags.panel === 'hidden') DebugOverlay.current.setCollapsed(true);
        return DebugOverlay.current;
    }

    // A/B toggles, read by StageLayers / PostFx / World. All on is the unmodified game.
    bloomOn = true;
    crtOn = true;
    lightsOn = true;
    /** Which layer is hidden for the GPU-cost probe ('all' = nothing hidden). `lightmap` is only the composite sprite; `entities` includes particles. */
    hiddenLayer: PerfLayer = 'all';
    /** Bloom blur resolution: true = half (a quarter of the pixel cost), false = full resolution. Starts at the shipped config, so the button label is right from the first draw. */
    bloomHalf: boolean = FiltersConfig.bloom.halfRes;
    /** Bloom Clip A/B (light bleed fix): true = the old per-channel clamp to white, false = the hue-safe clip (`BloomCrtFilter.hueSafe`). */
    bloomClamp = false;
    /** #189 UI font preview: starts from `?font=` / `?fontScope=`, then the Font / Font on buttons change it live. */
    private uiFont: UiFontId;
    private uiFontScope: UiFontScope;
    /** Any Google font by name (the font browser's "Open in game", or typed into the font bar): text and titles. */
    private googleText: string | null;
    private googleTitle: string | null;

    private readonly stats: RollingStats[];
    private lastFrameStart = 0;
    private lastLap = 0;
    private frameCpu = 0;
    private prevFrameCpu = 0;
    private prevFrameValid = false;
    private frameValid = true;
    private drawCalls = 0;
    private glAvailable = false;

    private building = false;
    private buildStart = 0;
    private lastMark = 0;
    private readonly buildMs = new Float64Array(4);
    private buildTotalMs = 0;
    private resetStart = 0;
    private resetTotalMs = 0;

    private frozen = false;
    private collapsed = false;
    /** `Stats` toggle: the readouts are shown (off leaves only the buttons, the compact phone layout). */
    private statsShown = true;
    private readonly renderers: (() => void)[] = [];
    private copyLabel = 'Copy';
    private copyTimer = 0;
    private linkLabel = 'Cave link';
    private linkTimer = 0;
    private readonly panel: HTMLDivElement;
    /** Game state (seed, cave, player, camera, skin, audio, light segments); wraps on narrow screens. */
    private readonly state: HTMLPreElement;
    /** Timing table. */
    private readonly text: HTMLPreElement;
    /** Counters and level-build lines (above the buttons). */
    private readonly counters: HTMLPreElement;
    /** Everything `Hide` collapses (readouts and button groups). */
    private readonly body: HTMLDivElement;
    /** State + timing column (hidden with the counters by `Stats`). */
    private readonly readouts: HTMLDivElement;
    /** The single pill left on screen while collapsed. */
    private readonly showPill: HTMLButtonElement;

    private constructor(
        app: PIXI.Application,
        private readonly flags: DebugFlags,
        private readonly toggles: DebugToggles,
        private readonly hooks: DebugOverlayHooks,
    ) {
        this.stats = Array.from({ length: STAGE_COUNT }, () => new RollingStats(WINDOW_FRAMES));
        this.uiFont = flags.uiFont;
        this.uiFontScope = flags.uiFontScope;
        applyUiFontPreview(this.uiFont, this.uiFontScope);
        this.googleText = flags.googleFont;
        this.googleTitle = flags.googleTitleFont;
        applyGoogleFontPreview(this.googleTitle, this.googleText);
        // Opened from the type specimen (`?font=` / `gfont=` / `gtitle=`): a font picker above the intro too (the panel sits under it)
        const query = new URLSearchParams(location.search);
        if (query.has('font') || query.has('gfont') || query.has('gtitle')) this.buildFontBar();

        // Runs after PIXI's own render (LOW priority): closes the frame's CPU accounting and the draw count
        app.ticker.add(() => this.afterRender(), undefined, UPDATE_PRIORITY.UTILITY);
        this.installDrawCounter(app.renderer);

        this.panel = document.createElement('div');
        this.state = document.createElement('pre');
        this.text = document.createElement('pre');
        this.counters = document.createElement('pre');
        this.body = document.createElement('div');
        this.readouts = document.createElement('div');
        this.showPill = this.button(() => 'Show', () => this.setCollapsed(false));
        this.buildPanel();
        // Modes drawer -> Masked button (the button -> drawer direction is the drawer's own onChange subscription)
        hooks.modeSettings.onChange(() => this.rerenderButtons());
        setInterval(() => this.refresh(), REFRESH_MS);
    }

    // ---- per-frame hooks (World.update) -----------------------------------------------------------------

    beginFrame(): void {
        const now = performance.now();
        if (this.lastFrameStart > 0) {
            const frame = now - this.lastFrameStart;
            this.stats[PerfStage.Frame].push(frame);
            if (this.prevFrameValid) this.stats[PerfStage.Unaccounted].push(Math.max(0, frame - this.prevFrameCpu));
        }
        this.lastFrameStart = now;
        this.lastLap = now;
        this.frameCpu = 0;
        this.frameValid = true;
    }

    /** Records the time since the previous lap (or `beginFrame`) into `stage`. */
    lap(stage: number): void {
        const now = performance.now();
        const delta = now - this.lastLap;
        this.stats[stage].push(delta);
        this.frameCpu += delta;
        this.lastLap = now;
    }

    /** Records a sub-timing someone else already measured (raycast, lightmap render); not added to the CPU sum. */
    record(stage: number, ms: number): void {
        this.stats[stage].push(ms);
    }

    /** The frame returned early (level swap): keep it out of the "unaccounted" statistic. */
    skipFrame(): void {
        this.frameValid = false;
    }

    /**
     * A skipped frame (level swap) records no render or draw-call sample: its `now - lastLap` also spans the physics
     * step and the whole detach + level build (100-260 ms on the iPad), which would sit in the fresh window's `render*`
     * max for the next 120 frames. Its draw count is dropped too (it belongs to the frame the swap cut short).
     */
    private afterRender(): void {
        const now = performance.now();
        const render = now - this.lastLap;
        if (this.frameValid) {
            this.stats[PerfStage.Render].push(render);
            this.stats[PerfStage.DrawCalls].push(this.drawCalls);
        }
        this.prevFrameCpu = this.frameCpu + render;
        this.prevFrameValid = this.frameValid;
        this.drawCalls = 0;
    }

    // ---- level build / reset (World, LevelFactory, Level) ---------------------------------------------

    beginBuild(): void {
        this.building = true;
        this.buildMs.fill(0);
        this.buildStart = this.lastMark = performance.now();
    }

    /** Adds the time since the previous mark to `phase`. No-op outside `beginBuild` / `endBuild`. */
    markBuild(phase: number): void {
        if (!this.building) return;
        const now = performance.now();
        this.buildMs[phase] += now - this.lastMark;
        this.lastMark = now;
    }

    endBuild(): void {
        this.building = false;
        this.buildTotalMs = performance.now() - this.buildStart;
        // Fresh window for the new cave; the build hitch is reported on its own line, not in the percentiles
        this.resetWindows();
    }

    beginReset(): void {
        this.resetStart = performance.now();
    }

    endReset(): void {
        this.resetTotalMs = performance.now() - this.resetStart;
    }

    // ---- UI ---------------------------------------------------------------------------------------------

    private resetWindows(): void {
        for (const s of this.stats) s.reset();
        this.lastFrameStart = 0;
        this.prevFrameValid = false;
    }

    private installDrawCounter(renderer: PIXI.Renderer): void {
        const gl = (renderer as unknown as { gl?: Record<string, unknown> }).gl;
        if (!gl || typeof gl.drawElements !== 'function') return;
        const wrap = (name: string) => {
            const original = gl[name];
            if (typeof original !== 'function') return;
            // Fixed arity on purpose: no rest-args array per draw call
            gl[name] = (a: unknown, b: unknown, c: unknown, d: unknown, e: unknown) => {
                this.drawCalls++;
                return original.call(gl, a, b, c, d, e);
            };
        };
        for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) wrap(name);
        this.glAvailable = true;
    }

    private waveStyle(): 'push' | 'swirl' {
        return this.flags.moteWavesSwirl ? 'swirl' : 'push';
    }

    private moteWaves(): 'off' | 'soft' | 'strong' {
        if (!this.flags.moteWaves) return 'off';
        return this.flags.moteWavesStrong ? 'strong' : 'soft';
    }

    /** Flips one `?debug` flag (the overlay is the only writer) and lets World re-apply what it affects. */
    private flipFlag(key: DebugToggleKey, apply: OverlayToggle | null): void {
        this.toggles.toggle(key);
        if (apply) this.hooks.onToggle(apply);
    }

    private buildPanel(): void {
        const panel = this.panel;
        panel.id = 'debug-overlay';
        // Two columns (state + timings | counters + buttons) that wrap on narrow screens, so a short landscape phone
        // fits the readout side by side and a portrait one stacks it. Capped to the dynamic viewport (browser chrome
        // included) and kept inside the safe areas, so the buttons can never be pushed off-screen.
        // z-index 950: above the HUD (900), below TransitionOverlay (1000) and the intro / pause menu (1100), so a menu
        // always owns input (the panel never covers Play / Tutorial / Modes) and the panel is live during play.
        Object.assign(panel.style, {
            position: 'fixed', zIndex: '950', maxWidth: '98vw', boxSizing: 'border-box',
            left: 'max(4px, env(safe-area-inset-left))',
            bottom: 'max(4px, env(safe-area-inset-bottom))',
            maxHeight: 'calc(100vh - 8px)',
            overflow: 'hidden',
            pointerEvents: 'none', // only the buttons take input, so the canvas stays playable underneath
            font: '11px/1.25 ui-monospace, Menlo, Consolas, monospace', color: TEXT_COLOR,
        });
        panel.style.maxHeight = 'calc(100dvh - 8px - env(safe-area-inset-bottom))'; // ignored where dvh is unsupported

        for (const pre of [this.state, this.text, this.counters]) {
            Object.assign(pre.style, {
                margin: '0', padding: '4px 6px', background: 'rgba(0,0,0,0.72)', borderRadius: '4px',
                whiteSpace: 'pre', overflow: 'hidden', font: 'inherit',
            });
        }
        // Long state lines (cave line, audio) wrap instead of widening the panel past a phone screen
        Object.assign(this.state.style, { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxWidth: 'min(94vw, 360px)' });

        const perf = this.group('Perf', [
            this.toggleButton('Bloom', () => this.bloomOn, () => { this.bloomOn = !this.bloomOn; this.hooks.onToggle('filters'); }),
            this.toggleButton('CRT', () => this.crtOn, () => { this.crtOn = !this.crtOn; this.hooks.onToggle('filters'); }),
            this.button(() => `Bloom ${this.bloomHalf ? 'half' : 'full'}`, () => { this.bloomHalf = !this.bloomHalf; this.hooks.onToggle('filters'); }),
            // Light bleed A/B: overbright glows keep their hue (new) or clamp each channel to white (old)
            this.button(() => `Clip ${this.bloomClamp ? 'white' : 'hue'}`, () => { this.bloomClamp = !this.bloomClamp; this.hooks.onToggle('filters'); }),
            this.toggleButton('Lights', () => this.lightsOn, () => { this.lightsOn = !this.lightsOn; this.hooks.onToggle('lights'); }),
            this.button(() => `Layer: ${this.hiddenLayer === 'all' ? 'all' : '-' + this.hiddenLayer}`, () => {
                const i = PERF_LAYERS.indexOf(this.hiddenLayer);
                this.hiddenLayer = PERF_LAYERS[(i + 1) % PERF_LAYERS.length];
                this.hooks.onToggle('layers');
            }),
        ]);
        const debug = this.group('Debug', [
            this.toggleButton('Wall Rim', () => this.flags.showWallRim, () => this.flipFlag('showWallRim', 'geometry')),
            this.toggleButton('Collisions', () => this.flags.showCollisionMarkers, () => this.flipFlag('showCollisionMarkers', null)),
            this.toggleButton('Wireframe', () => this.flags.showContourWireframe, () => this.flipFlag('showContourWireframe', 'geometry')),
            this.toggleButton('Map Reveal', () => this.flags.showMapReveal, () => this.flipFlag('showMapReveal', 'mapReveal')),
            this.button(() => `Stalker ${this.flags.stalkerAlwaysKnows ? 'always' : 'senses'}`, () => this.flipFlag('stalkerAlwaysKnows', null)),
            // #206 play-test: the old Stalker speed against the new one, live
            this.button(() => `Stalker speed ${this.flags.stalkerOldSpeed ? 'old' : 'new'}`, () => this.flipFlag('stalkerOldSpeed', null)),
            this.toggleButton('Masked', () => this.hooks.modeSettings.masked, () => { this.hooks.modeSettings.toggleMasked(); }),
            // #207 play-test: the Ascendant look without hunting the cave's Stalkers (once per cave, like the real one)
            this.button(() => 'Ascend', () => this.hooks.ascend()),
            // #255 play-test: the knockback, orb pop and color drain without a Stalker (twice from a fresh light starts the drain)
            this.button(() => 'Sting me', () => this.hooks.stingPlayer()),
            // #184 play-test: Stalker hit and death effects on demand (the nearest Stalker, hit as if from the player)
            this.button(() => 'Spawn Stalker', () => this.hooks.stalker('spawn')),
            this.button(() => 'Hit Stalker', () => this.hooks.stalker('hit')),
            this.button(() => 'Kill Stalker', () => this.hooks.stalker('kill')),
            // FEEL-7 mouse tuning (read live by World every frame, so no re-apply)
            this.toggleButton('Hover Steer', () => this.flags.mouseHoverSteer, () => this.flipFlag('mouseHoverSteer', null)),
            this.button(() => `Snap ${this.flags.mouseNoSnap ? 'off' : 'on'}`, () => this.flipFlag('mouseNoSnap', null)),
            // v0.7.0 playtest A/B: a weightier, curved turn against the instant snap (every input, live)
            this.button(() => `Turn ${this.flags.weightyTurn ? 'weighty' : 'snap'}`, () => this.flipFlag('weightyTurn', null)),
            // #152 A/B: read at the next cave (a light-out restart or exit), so the glow already drawn stays as it is
            this.button(() => `Glow ${this.flags.lidarGlowStrokes ? 'strokes' : 'mesh'}`, () => this.flipFlag('lidarGlowStrokes', null)),
            // Shadow edges A/B: exact (corner rays) against the old fixed rays only, live
            this.button(() => `Shadows ${this.flags.lightFixedRays ? 'rays' : 'exact'}`, () => this.flipFlag('lightFixedRays', null)),
            // The motes, on by default: off to measure their cost, live
            this.toggleButton('Motes', () => this.flags.motes, () => this.flipFlag('motes', null)),
            // Play-test: how hard sonar waves stir the motes, from the next wave
            this.button(() => `Waves ${this.moteWaves()}`, () => {
                const was = this.moteWaves();
                if (was !== 'soft') this.flipFlag('moteWaves', null);
                if (was !== 'off') this.flipFlag('moteWavesStrong', null);
            }),
            this.button(() => `Wave style ${this.waveStyle()}`, () => this.flipFlag('moteWavesSwirl', null)),
            // #187 play-test: reloads with the next look (same seed / depth params), since a look is built with the cave
            this.button(() => `Sentry ${this.flags.sentryLook}`, () => {
                const i = SENTRY_LOOK_NAMES.indexOf(this.flags.sentryLook);
                const params = new URLSearchParams(location.search);
                params.set('sentry', SENTRY_LOOK_NAMES[(i + 1) % SENTRY_LOOK_NAMES.length]);
                location.search = params.toString();
            }),
            // Stalker look play-test: reloads with the next look, like the Sentry button
            this.button(() => `Stalker look ${this.flags.stalkerLook}`, () => {
                const i = STALKER_LOOK_NAMES.indexOf(this.flags.stalkerLook);
                const params = new URLSearchParams(location.search);
                params.set('stalker', STALKER_LOOK_NAMES[(i + 1) % STALKER_LOOK_NAMES.length]);
                location.search = params.toString();
            }),
            // Color consultation: reloads with the next LIDAR palette, like the Sentry button
            this.button(() => `LIDAR ${this.flags.lidarPalette}`, () => {
                const i = LIDAR_PALETTE_NAMES.indexOf(this.flags.lidarPalette);
                const params = new URLSearchParams(location.search);
                params.set('lidar', LIDAR_PALETTE_NAMES[(i + 1) % LIDAR_PALETTE_NAMES.length]);
                location.search = params.toString();
            }),
        ]);
        // #256 onboarding takes: the teaching style and a brand-new player's first run, each a reload (they shape the intro)
        const teach = this.group('Teach', [
            this.button(() => `Teach ${this.flags.teachStyle}`, () => {
                const params = new URLSearchParams(location.search);
                params.set('teach', TEACH_STYLES[(TEACH_STYLES.indexOf(this.flags.teachStyle) + 1) % TEACH_STYLES.length]);
                location.search = params.toString();
            }),
            this.button(() => `First run ${this.flags.firstRun ? 'on' : 'off'}`, () => {
                const params = new URLSearchParams(location.search);
                if (this.flags.firstRun) params.delete('firstrun');
                else params.set('firstrun', '');
                location.search = params.toString();
            }),
        ]);
        // #189: the candidate UI fonts on the real intro / pause / HUD / cards, live; the URL keeps the choice for a reload
        const type = this.group('Type', [
            this.button(() => `Font ${this.uiFont}`, () => {
                this.uiFont = UI_FONT_IDS[(UI_FONT_IDS.indexOf(this.uiFont) + 1) % UI_FONT_IDS.length];
                this.applyUiFont();
            }),
            this.button(() => `Font on ${this.uiFontScope === 'all' ? 'all UI' : 'titles'}`, () => {
                this.uiFontScope = this.uiFontScope === 'all' ? 'title' : 'all';
                this.applyUiFont();
            }),
        ]);
        const actions = this.group('Panel', [
            this.toggleButton('Freeze', () => this.frozen, () => { this.frozen = !this.frozen; }),
            this.button(() => this.copyLabel, () => this.copyReadout()),
            this.button(() => this.linkLabel, () => this.copyCaveLink()),
            this.button(() => 'Reset', () => { this.resetWindows(); this.refresh(true); }),
            this.toggleButton('Stats', () => this.statsShown, () => this.setStatsShown(!this.statsShown)),
            this.button(() => 'Hide', () => this.setCollapsed(true)),
        ]);

        const left = this.readouts;
        Object.assign(left.style, { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' });
        left.append(this.state, this.text);
        const right = document.createElement('div');
        Object.assign(right.style, { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start', maxWidth: '340px' });
        right.append(this.counters, perf, debug, teach, type, actions);

        // Scrolls when the panel is taller than the screen (more buttons than a short window fits): the scrolling body
        // takes pointer input, so a wheel or a drag over it scrolls instead of the buttons falling off the top
        Object.assign(this.body.style, {
            display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '4px',
            maxHeight: 'calc(100vh - 8px)', overflowY: 'auto', overscrollBehavior: 'contain', pointerEvents: 'auto',
        });
        this.body.style.maxHeight = 'calc(100dvh - 8px - env(safe-area-inset-bottom))'; // ignored where dvh is unsupported
        this.body.append(left, right);
        this.showPill.style.display = 'none';
        panel.append(this.body, this.showPill);
        document.body.appendChild(panel);
        // No refresh here: World is still mid-construction, so its sample callback isn't safe yet. The interval fills it.
    }

    /** #189: a font + scope picker pinned top-center above every overlay (the intro included), only with `?font=`. */
    private buildFontBar(): void {
        const bar = document.createElement('div');
        Object.assign(bar.style, {
            position: 'fixed', top: '6px', left: '50%', transform: 'translateX(-50%)', zIndex: '1300',
            display: 'flex', gap: '6px', alignItems: 'center', padding: '4px 6px', borderRadius: '8px',
            background: 'rgba(0,0,0,0.78)', border: '1px solid #4a8a4a', font: '12px/1.2 system-ui, sans-serif', color: TEXT_COLOR,
        });
        const field = { background: 'rgba(20,40,20,0.95)', color: TEXT_COLOR, border: '1px solid #4a8a4a', borderRadius: '6px', minHeight: '32px', font: 'inherit' };
        const select = document.createElement('select');
        Object.assign(select.style, field);
        const option = (id: UiFontId, label: string) => {
            const o = document.createElement('option');
            o.value = id;
            o.textContent = label;
            o.selected = id === this.uiFont;
            return o;
        };
        select.append(option('current', 'Jersey 10 (current)'));
        for (const style of ['quadrata', 'corporate'] as const) {
            const group = document.createElement('optgroup');
            group.label = UI_FONT_STYLE_LABELS[style];
            for (const c of UI_FONT_CANDIDATES.filter(x => x.style === style)) group.append(option(c.id, c.name));
            select.append(group);
        }
        // Any Google font by name, text and titles apart (the font browser's job in the game itself)
        const google = (placeholder: string, value: string | null, set: (name: string | null) => void) => {
            const input = document.createElement('input');
            input.type = 'text';
            input.placeholder = placeholder;
            input.value = value ?? '';
            input.autocomplete = 'off';
            input.spellcheck = false;
            Object.assign(input.style, field, { width: '9.5rem', padding: '0 8px' });
            input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') input.blur(); }); // typing never reaches the game's keys
            input.addEventListener('change', () => {
                const name = parseFamilyParam(input.value);
                const bad = input.value.trim() !== '' && name === null;
                input.style.borderColor = bad ? '#ff6a6a' : '#4a8a4a';
                if (bad) return;
                set(name);
                this.applyGoogle();
            });
            return input;
        };
        const titleInput = google('Title: Google font', this.googleTitle, name => { this.googleTitle = name; });
        const textInput = google('Text: Google font', this.googleText, name => { this.googleText = name; });
        select.addEventListener('change', () => {
            this.uiFont = select.value as UiFontId;
            this.googleTitle = this.googleText = null; // a shortlist font replaces any typed one
            titleInput.value = textInput.value = '';
            this.applyGoogle();
            this.applyUiFont();
            this.rerenderButtons();
            select.blur(); // arrows and Space go back to the game / menu
        });
        const scope = document.createElement('button');
        scope.type = 'button';
        scope.tabIndex = -1;
        Object.assign(scope.style, field, { padding: '0 10px', cursor: 'pointer' });
        const renderScope = () => { scope.textContent = this.uiFontScope === 'all' ? 'On all UI' : 'On titles only'; };
        scope.addEventListener('click', () => {
            this.uiFontScope = this.uiFontScope === 'all' ? 'title' : 'all';
            this.applyUiFont();
            this.rerenderButtons();
            renderScope();
        });
        renderScope();
        const label = document.createElement('span');
        label.textContent = 'Font';
        bar.append(label, select, scope, titleInput, textInput);
        bar.style.flexWrap = 'wrap';
        bar.style.justifyContent = 'center';
        bar.style.maxWidth = '96vw';
        document.body.appendChild(bar);
    }

    private applyGoogle(): void {
        applyGoogleFontPreview(this.googleTitle, this.googleText);
        const params = new URLSearchParams(location.search);
        for (const [key, name] of [['gtitle', this.googleTitle], ['gfont', this.googleText]] as const) {
            if (name) params.set(key, name); else params.delete(key);
        }
        history.replaceState(history.state, '', `${location.pathname}?${params.toString()}${location.hash}`);
    }

    private applyUiFont(): void {
        applyUiFontPreview(this.uiFont, this.uiFontScope);
        const params = new URLSearchParams(location.search);
        params.set('font', this.uiFont);
        params.set('fontScope', this.uiFontScope);
        history.replaceState(history.state, '', `${location.pathname}?${params.toString()}${location.hash}`);
    }

    /** A labelled, wrapping row of buttons. */
    private group(title: string, buttons: HTMLButtonElement[]): HTMLDivElement {
        const row = document.createElement('div');
        Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px' });
        const label = document.createElement('span');
        label.textContent = title.toUpperCase();
        Object.assign(label.style, {
            fontSize: '9px', letterSpacing: '0.08em', opacity: '0.7', width: '100%',
            padding: '0 2px', textShadow: '0 0 3px #000, 0 0 3px #000',
        });
        row.append(label, ...buttons);
        return row;
    }

    /** `Stats` off hides the readouts (buttons stay) and pauses the refresh; on refreshes at once. */
    private setStatsShown(shown: boolean): void {
        this.statsShown = shown;
        this.readouts.style.display = shown ? 'flex' : 'none';
        this.counters.style.display = shown ? 'block' : 'none';
        if (shown) this.refresh(true);
    }

    /** Hide collapses the whole panel to one `Show` pill and pauses the refresh; Show restores and refreshes at once. */
    private setCollapsed(collapsed: boolean): void {
        this.collapsed = collapsed;
        this.body.style.display = collapsed ? 'none' : 'flex';
        this.showPill.style.display = collapsed ? 'inline-block' : 'none';
        if (!collapsed) this.refresh(true);
    }

    private button(label: () => string, onClick: () => void, pressed?: () => boolean): HTMLButtonElement {
        const b = document.createElement('button');
        b.type = 'button';
        b.tabIndex = -1; // never take keyboard focus: Space must keep firing LIDAR, not re-click the button
        Object.assign(b.style, {
            pointerEvents: 'auto', minHeight: '40px', minWidth: '64px', padding: '0 10px',
            font: 'inherit', fontWeight: '600', borderRadius: '6px', touchAction: 'manipulation',
            userSelect: 'none', webkitUserSelect: 'none', cursor: 'pointer',
        });
        const render = () => {
            b.textContent = label();
            const on = pressed?.();
            if (pressed) b.setAttribute('aria-pressed', String(on));
            // Pressed toggles are filled, so the state reads at a glance; plain / off buttons stay dark
            Object.assign(b.style, on
                ? { color: '#062006', background: 'rgba(150,235,150,0.92)', border: '1px solid #c8ffc8' }
                : { color: TEXT_COLOR, background: 'rgba(20,40,20,0.85)', border: '1px solid #4a8a4a' });
        };
        this.renderers.push(render);
        b.addEventListener('click', () => {
            onClick();
            this.rerenderButtons(); // a toggle can change another label (Masked via ModeSettings, Copy)
            b.blur();
        });
        render();
        return b;
    }

    /** An on/off button: fixed label, state shown by `aria-pressed` and a filled style. */
    private toggleButton(label: string, isOn: () => boolean, onClick: () => void): HTMLButtonElement {
        return this.button(() => label, onClick, isOn);
    }

    private toggleState() {
        return {
            bloomOn: this.bloomOn, crtOn: this.crtOn, bloomHalf: this.bloomHalf, lightsOn: this.lightsOn,
            hiddenLayer: this.hiddenLayer,
            wallRim: this.flags.showWallRim, collisions: this.flags.showCollisionMarkers,
            wireframe: this.flags.showContourWireframe, mapReveal: this.flags.showMapReveal,
            stalkerAlwaysKnows: this.flags.stalkerAlwaysKnows, stalkerOldSpeed: this.flags.stalkerOldSpeed,
            mouseHoverSteer: this.flags.mouseHoverSteer, mouseNoSnap: this.flags.mouseNoSnap,
            glowStrokes: this.flags.lidarGlowStrokes, motes: this.flags.motes, moteWaves: `${this.moteWaves()} ${this.waveStyle()}`,
            masked: this.hooks.modeSettings.masked,
        };
    }

    /** The whole readout as one pasteable block: build + device header, game state, timing table, counters, then every toggle. */
    private readoutText(): string {
        return [
            ...copyHeaderLines({
                buildId: __BUILD_ID__,
                width: window.innerWidth,
                height: window.innerHeight,
                dpr: window.devicePixelRatio,
                userAgent: navigator.userAgent,
            }),
            this.state.textContent ?? '',
            this.text.textContent ?? '',
            this.counters.textContent ?? '',
            togglesLine(this.toggleState()),
        ].join('\n');
    }

    /**
     * Copy button. Uses the async clipboard API where the page is a secure context (https, localhost);
     * a LAN `http://` preview is not one, so it falls back to a selected textarea + execCommand, which has to
     * run synchronously inside the click.
     */
    private copyReadout(): void {
        if (this.collapsed || this.frozen || !this.statsShown) this.refresh(true); // never copy a stale or never-filled readout
        this.copyText(this.readoutText(), ok => this.flashCopyLabel(ok ? 'Copied' : 'Copy failed'));
    }

    /**
     * Cave link button (#145): copies `?seed=&depth=` for the live cave, so a playtester can send the exact cave they
     * hit a problem in. Tutorial rooms have no link ("No cave link").
     */
    private copyCaveLink(): void {
        const link = this.hooks.caveLink();
        const flash = (label: string) => {
            this.linkLabel = label;
            this.rerenderButtons();
            window.clearTimeout(this.linkTimer);
            this.linkTimer = window.setTimeout(() => {
                this.linkLabel = 'Cave link';
                this.rerenderButtons();
            }, 1500);
        };
        if (!link) {
            flash('No cave link');
            return;
        }
        this.copyText(link, ok => flash(ok ? 'Link copied' : 'Copy failed'));
    }

    /** Clipboard API where it works, else the selected-textarea fallback (must run inside the click). */
    private copyText(text: string, done: (ok: boolean) => void): void {
        if (window.isSecureContext && navigator.clipboard?.writeText) {
            navigator.clipboard.writeText(text).then(() => done(true), () => done(this.copyViaSelection(text)));
        } else {
            done(this.copyViaSelection(text));
        }
    }

    private copyViaSelection(text: string): boolean {
        const area = document.createElement('textarea');
        area.value = text;
        area.readOnly = true; // keeps the iOS keyboard closed
        Object.assign(area.style, { position: 'fixed', left: '-9999px', top: '0', fontSize: '16px', opacity: '0' });
        document.body.appendChild(area);
        area.select();
        area.setSelectionRange(0, text.length);
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch {
            ok = false;
        }
        area.remove();
        return ok;
    }

    private flashCopyLabel(label: string): void {
        this.copyLabel = label;
        this.rerenderButtons();
        window.clearTimeout(this.copyTimer);
        this.copyTimer = window.setTimeout(() => {
            this.copyLabel = 'Copy';
            this.rerenderButtons();
        }, 1500);
    }

    private rerenderButtons(): void {
        for (const render of this.renderers) render();
    }

    private refresh(force = false): void {
        if (!force && (this.frozen || this.collapsed || !this.statsShown)) return;
        const s = this.hooks.sample();
        const st = this.stats;
        const num = (v: number, digits: number, width = 6) => v.toFixed(digits).padStart(width);
        const frameP50 = st[PerfStage.Frame].p50();
        const lines: string[] = [];
        const extra: string[] = [];

        lines.push(`${frameP50 > 0 ? (1000 / frameP50).toFixed(0) : '--'} fps  zoom ${s.zoom.toFixed(2)}  ${s.viewWidth}x${s.viewHeight}`);
        lines.push(`${s.levelLabel}  window ${WINDOW_FRAMES}f${this.frozen ? '  FROZEN' : ''}`);
        lines.push(`${'ms'.padEnd(10)}${'p50'.padStart(6)}${'p95'.padStart(6)}${'max'.padStart(6)}`);
        for (const [stage, label, unit] of ROWS) {
            if (stage === PerfStage.DrawCalls && !this.glAvailable) {
                lines.push(`${label.padEnd(10)}${'n/a'.padStart(6)}`);
                continue;
            }
            const digits = unit === 'ms' ? 1 : unit === 'f' ? 2 : 0;
            lines.push(`${label.padEnd(10)}${num(st[stage].p50(), digits)}${num(st[stage].p95(), digits)}${num(st[stage].max(), digits)}`);
        }
        const fs = st[PerfStage.Frame];
        const pct = (t: number) => (100 * fs.fractionAbove(t)).toFixed(0).padStart(3);
        lines.push(`jank >17.5ms${pct(17.5)}%  >25ms${pct(25)}%  >34ms${pct(34)}%`);
        extra.push(`lights ${s.lightsDrawn} drawn / ${s.lightsCulled} culled / ${s.lightsTotal} total`);
        extra.push(`lidar glow ${s.glowSegments} segs, ${s.glowPoints} pts  echoes ${s.echoPings}`);
        // Short lines: the counters column is 340 px wide and clips (a longer particles line hid the culled count)
        extra.push(`particles ${s.particlesAlive} alive / ${s.particlesCapacity} preallocated`);
        extra.push(`effects ${s.effectsActive} active / ${s.effectsPooled} pooled / ${s.effectsCulled} culled`);
        extra.push(`ents ${s.entities}  walls ${s.wallChunks - s.wallsCulled} drawn / ${s.wallChunks} chunks`);
        const b = this.buildMs;
        extra.push(`build ${this.buildTotalMs.toFixed(1)} ms (reset ${this.resetTotalMs.toFixed(1)})`);
        extra.push(` map+place ${b[BuildPhase.Map].toFixed(1)}  contours ${b[BuildPhase.Contours].toFixed(1)}`);
        extra.push(` physics ${b[BuildPhase.Physics].toFixed(1)}  visuals ${b[BuildPhase.Visuals].toFixed(1)}`);
        extra.push('* CPU submit only  ** frame - CPU = GPU/vsync wait');
        this.state.textContent = debugStateLines(s.state).join('\n');
        this.text.textContent = lines.join('\n');
        this.counters.textContent = extra.join('\n');
    }
}
