import { UPDATE_PRIORITY } from 'pixi.js';
import type * as PIXI from 'pixi.js';
import { FiltersConfig } from '../config/FiltersConfig.ts';
import { RollingStats } from './rollingStats';

/**
 * `?perf` profiling overlay: per-stage CPU timings, counters, level-build breakdown and live A/B toggles,
 * for desktop and tablet measurements (docs/performance.md). Works in production builds too (not DEV-gated),
 * so it can be used on a deployed preview.
 *
 * Zero cost when the page was not opened with `?perf`: `PerfOverlay.create` returns null, so `PerfOverlay.current`
 * and `World.perf` stay null and nothing is allocated, no DOM exists, no interval, ticker callback or GL
 * wrapper is installed. The only residue in normal play is a null check per timed stage.
 *
 * Timing is a lap timer: `beginFrame()` stamps the frame, each `lap(stage)` costs one `performance.now()` and
 * records the time since the previous lap. Percentiles are computed only by the 4 Hz refresh. The panel is
 * plain DOM (never `PIXI.Text`, which would re-rasterize and skew WebGL timings).
 *
 * This module has no top-level `window`/`document` access: `Level` and `LevelFactory` import it and plain-Node
 * tests import those.
 */

/** Rolling-stat slots. Time stages are ms; `DrawCalls` is a count per frame. */
export const PerfStage = {
    Frame: 0, Input: 1, Physics: 2, Level: 3, Particles: 4, LidarUpdate: 5, Camera: 6, Lights: 7,
    Raycast: 8, LightRender: 9, Masking: 10, LidarRender: 11, Render: 12, Unaccounted: 13, DrawCalls: 14,
} as const;
const STAGE_COUNT = 15;

/** Level-build buckets (`markBuild`). Map generation and entity placement share the first one. */
export const BuildPhase = { Map: 0, Contours: 1, Physics: 2, Visuals: 3 } as const;

/** Low-rate counters `sampleWorldPerf` (core/WorldPerfProbe) reads off the live game objects when the overlay refreshes (4 Hz). */
export interface PerfSample {
    lightsTotal: number;
    lightsCulled: number;
    lightsDrawn: number;
    glowSegments: number;
    glowPoints: number;
    particlesAlive: number;
    particlesCapacity: number;
    effectsActive: number;
    effectsPooled: number;
    entities: number;
    zoom: number;
    viewWidth: number;
    viewHeight: number;
    levelLabel: string;
    /** The PIXI debug text re-rasterizes every frame while on and skews timings. */
    debugTextOn: boolean;
}

/** What a toggle changed, so World can re-apply just that part ('filters' -> PostFx, the rest -> StageLayers). */
export type PerfToggle = 'filters' | 'lights' | 'lightmap' | 'layers';

export interface PerfOverlayOptions {
    /** Dock the panel bottom-right instead of bottom-left, so it clears the top-left `?debug` text. */
    anchorRight?: boolean;
    /** True while `?debug` key 1 hides the lights layer: the Lights button then reads `HIDDEN` instead of `ON`. */
    lightsHidden?: () => boolean;
}

const LIGHTMAP_SCALES = [1, 0.75, 0.5];
/** Diagnostic: hide one layer at a time to see where the GPU time goes. */
const PERF_LAYERS = ['all', 'lightmap', 'walls', 'entities', 'lidar'] as const;
type PerfLayer = typeof PERF_LAYERS[number];
const WINDOW_FRAMES = 120;
const REFRESH_MS = 250;

// Rows of the text table: [stage, label, unit]. Indented labels are sub-timings of the row above them.
const ROWS: [number, string, 'ms' | 'n'][] = [
    [PerfStage.Frame, 'frame', 'ms'],
    [PerfStage.Input, 'input', 'ms'],
    [PerfStage.Physics, 'physics', 'ms'],
    [PerfStage.Level, 'level', 'ms'],
    [PerfStage.Particles, 'particles', 'ms'],
    [PerfStage.LidarUpdate, 'lidar upd', 'ms'],
    [PerfStage.Camera, 'camera', 'ms'],
    [PerfStage.Lights, 'lights', 'ms'],
    [PerfStage.Raycast, ' raycast', 'ms'],
    [PerfStage.LightRender, ' lightmap', 'ms'],
    [PerfStage.Masking, 'masking', 'ms'],
    [PerfStage.LidarRender, 'lidar rnd', 'ms'],
    [PerfStage.Render, 'render*', 'ms'],
    [PerfStage.Unaccounted, 'unacct**', 'ms'],
    [PerfStage.DrawCalls, 'draws', 'n'],
];

export class PerfOverlay {
    /** The active overlay, or null unless the page was opened with `?perf` (set by `create`). */
    static current: PerfOverlay | null = null;

    /** True when the page was opened with `?perf`. */
    static isRequested(): boolean {
        try {
            return new URLSearchParams(window.location.search).has('perf');
        } catch {
            return false;
        }
    }

    /** Builds the overlay and makes it `current`, or returns null (touching nothing) without `?perf`. */
    static create(
        app: PIXI.Application,
        sample: () => PerfSample,
        onToggle: (toggle: PerfToggle) => void,
        options: PerfOverlayOptions = {},
    ): PerfOverlay | null {
        if (!PerfOverlay.isRequested()) return null;
        PerfOverlay.current = new PerfOverlay(app, sample, onToggle, options);
        return PerfOverlay.current;
    }

    // A/B toggles, read by StageLayers / PostFx / World. All on / 1x is the unmodified game.
    bloomOn = true;
    crtOn = true;
    lightsOn = true;
    lightmapScale = 1;
    /** Which layer is hidden for the GPU-cost probe ('all' = nothing hidden). `lightmap` is only the composite sprite; `entities` includes particles. */
    hiddenLayer: PerfLayer = 'all';
    /** Bloom blur resolution: true = half (a quarter of the pixel cost), false = full resolution. Starts at the shipped config, so the button label is right from the first draw. */
    bloomHalf: boolean = FiltersConfig.bloom.halfRes;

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
    private readonly renderers = new Map<HTMLButtonElement, () => void>();
    private copyLabel = 'Copy';
    private copyTimer = 0;
    private readonly panel: HTMLDivElement;
    /** Timing table (left column). */
    private readonly text: HTMLPreElement;
    /** Counters and level-build lines (right column, above the buttons). */
    private readonly counters: HTMLPreElement;
    private readonly controls: HTMLDivElement;

    private constructor(
        app: PIXI.Application,
        private readonly sample: () => PerfSample,
        private readonly onToggle: (toggle: PerfToggle) => void,
        private readonly options: PerfOverlayOptions,
    ) {
        this.stats = Array.from({ length: STAGE_COUNT }, () => new RollingStats(WINDOW_FRAMES));

        // Runs after PIXI's own render (LOW priority): closes the frame's CPU accounting and the draw count
        app.ticker.add(() => this.afterRender(), undefined, UPDATE_PRIORITY.UTILITY);
        this.installDrawCounter(app.renderer);

        this.panel = document.createElement('div');
        this.text = document.createElement('pre');
        this.counters = document.createElement('pre');
        this.controls = document.createElement('div');
        this.buildPanel();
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

    private afterRender(): void {
        const now = performance.now();
        const render = now - this.lastLap;
        this.stats[PerfStage.Render].push(render);
        this.prevFrameCpu = this.frameCpu + render;
        this.prevFrameValid = this.frameValid;
        this.stats[PerfStage.DrawCalls].push(this.drawCalls);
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

    private buildPanel(): void {
        const panel = this.panel;
        panel.id = 'perf-overlay';
        // Two columns (timings | counters + buttons) that wrap on narrow screens, so a short landscape phone fits
        // the whole readout side by side and a portrait one stacks it. Capped to the dynamic viewport (browser
        // chrome included) and kept inside the safe areas, so the buttons can never be pushed off-screen.
        Object.assign(panel.style, {
            position: 'fixed', zIndex: '1200', maxWidth: '98vw', boxSizing: 'border-box',
            [this.options.anchorRight ? 'right' : 'left']: this.options.anchorRight ? 'max(4px, env(safe-area-inset-right))' : 'max(4px, env(safe-area-inset-left))',
            bottom: 'max(4px, env(safe-area-inset-bottom))',
            maxHeight: 'calc(100vh - 8px)',
            display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '4px', overflow: 'hidden',
            pointerEvents: 'none', // only the buttons take input, so the canvas stays playable underneath
            font: '11px/1.25 ui-monospace, Menlo, Consolas, monospace', color: '#d8ffd8',
        });
        panel.style.maxHeight = 'calc(100dvh - 8px - env(safe-area-inset-bottom))'; // ignored where dvh is unsupported

        for (const pre of [this.text, this.counters]) {
            Object.assign(pre.style, {
                margin: '0', padding: '4px 6px', background: 'rgba(0,0,0,0.72)', borderRadius: '4px',
                whiteSpace: 'pre', overflow: 'hidden', font: 'inherit',
            });
        }

        Object.assign(this.controls.style, { display: 'flex', flexWrap: 'wrap', gap: '4px', maxWidth: '340px' });

        this.controls.append(
            this.button(() => `Bloom ${this.bloomOn ? 'ON' : 'OFF'}`, () => { this.bloomOn = !this.bloomOn; this.onToggle('filters'); }),
            this.button(() => `CRT ${this.crtOn ? 'ON' : 'OFF'}`, () => { this.crtOn = !this.crtOn; this.onToggle('filters'); }),
            this.button(() => `Lights ${!this.lightsOn ? 'OFF' : this.options.lightsHidden?.() ? 'HIDDEN' : 'ON'}`, () => { this.lightsOn = !this.lightsOn; this.onToggle('lights'); }),
            this.button(() => `Lightmap ${this.lightmapScale.toFixed(2)}x`, () => {
                const i = LIGHTMAP_SCALES.indexOf(this.lightmapScale);
                this.lightmapScale = LIGHTMAP_SCALES[(i + 1) % LIGHTMAP_SCALES.length];
                this.onToggle('lightmap');
            }),
            this.button(() => `Layer: ${this.hiddenLayer === 'all' ? 'all' : '-' + this.hiddenLayer}`, () => {
                const i = PERF_LAYERS.indexOf(this.hiddenLayer);
                this.hiddenLayer = PERF_LAYERS[(i + 1) % PERF_LAYERS.length];
                this.onToggle('layers');
            }),
            this.button(() => `Bloom ${this.bloomHalf ? 'half' : 'full'}`, () => { this.bloomHalf = !this.bloomHalf; this.onToggle('filters'); }),
            this.button(() => (this.frozen ? 'Frozen' : 'Freeze'), () => { this.frozen = !this.frozen; }),
            this.button(() => this.copyLabel, () => this.copyReadout()),
            this.button(() => 'Reset', () => { this.resetWindows(); this.refresh(true); }),
            this.button(() => (this.collapsed ? 'Show' : 'Hide'), () => {
                this.collapsed = !this.collapsed;
                this.text.style.display = this.counters.style.display = this.collapsed ? 'none' : 'block';
            }),
        );

        const right = document.createElement('div');
        Object.assign(right.style, { display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' });
        right.append(this.counters, this.controls);
        panel.append(this.text, right);
        document.body.appendChild(panel);
        // No refresh here: World is still mid-construction, so its sample callback isn't safe yet. The interval fills it.
    }

    private button(label: () => string, onClick: () => void): HTMLButtonElement {
        const b = document.createElement('button');
        b.type = 'button';
        b.tabIndex = -1; // never take keyboard focus: Space must keep firing LIDAR, not re-click the button
        Object.assign(b.style, {
            pointerEvents: 'auto', minHeight: '40px', minWidth: '64px', padding: '0 10px',
            font: 'inherit', fontWeight: '600', color: '#d8ffd8', background: 'rgba(20,40,20,0.85)',
            border: '1px solid #4a8a4a', borderRadius: '6px', touchAction: 'manipulation',
            userSelect: 'none', webkitUserSelect: 'none', cursor: 'pointer',
        });
        const render = () => { b.textContent = label(); };
        this.renderers.set(b, render);
        b.addEventListener('click', () => {
            onClick();
            render();
            b.blur();
        });
        render();
        return b;
    }

    /** The whole readout as one pasteable block: a device header, the timing table, then the counters. */
    private readoutText(): string {
        const header = `perf ${window.innerWidth}x${window.innerHeight} dpr ${window.devicePixelRatio} | ${navigator.userAgent}`;
        return `${header}
${this.text.textContent ?? ''}
${this.counters.textContent ?? ''}`;
    }

    /**
     * Copy button. Uses the async clipboard API where the page is a secure context (https, localhost);
     * a LAN `http://` preview is not one, so it falls back to a selected textarea + execCommand, which has to
     * run synchronously inside the click.
     */
    private copyReadout(): void {
        const text = this.readoutText();
        const done = (ok: boolean) => this.flashCopyLabel(ok ? 'Copied' : 'Copy failed');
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

    /** Re-reads the button labels after something else changed what they show (`?debug` key 1). */
    syncControls(): void {
        this.rerenderButtons();
    }

    private rerenderButtons(): void {
        for (const render of this.renderers.values()) render();
    }

    private refresh(force = false): void {
        if ((this.frozen && !force) || this.collapsed) return;
        const s = this.sample();
        const st = this.stats;
        const num = (v: number, digits: number, width = 6) => v.toFixed(digits).padStart(width);
        const frameP50 = st[PerfStage.Frame].p50();
        const lines: string[] = [];
        const extra: string[] = [];

        lines.push(`${frameP50 > 0 ? (1000 / frameP50).toFixed(0) : '--'} fps  zoom ${s.zoom.toFixed(2)}  ${s.viewWidth}x${s.viewHeight}`);
        lines.push(`${s.levelLabel}  window ${WINDOW_FRAMES}f${this.frozen ? '  FROZEN' : ''}`);
        if (s.debugTextOn) lines.push('! debug text ON: skews timings');
        lines.push(`${'ms'.padEnd(10)}${'p50'.padStart(6)}${'p95'.padStart(6)}${'max'.padStart(6)}`);
        for (const [stage, label, unit] of ROWS) {
            if (stage === PerfStage.DrawCalls && !this.glAvailable) {
                lines.push(`${label.padEnd(10)}${'n/a'.padStart(6)}`);
                continue;
            }
            const digits = unit === 'ms' ? 1 : 0;
            lines.push(`${label.padEnd(10)}${num(st[stage].p50(), digits)}${num(st[stage].p95(), digits)}${num(st[stage].max(), digits)}`);
        }
        const fs = st[PerfStage.Frame];
        const pct = (t: number) => (100 * fs.fractionAbove(t)).toFixed(0).padStart(3);
        lines.push(`jank >17.5ms${pct(17.5)}%  >25ms${pct(25)}%  >34ms${pct(34)}%`);
        extra.push(`lights ${s.lightsDrawn} drawn / ${s.lightsCulled} culled / ${s.lightsTotal} total`);
        extra.push(`lidar glow ${s.glowSegments} segs, ${s.glowPoints} pts`);
        extra.push(`particles ${s.particlesAlive} alive / ${s.particlesCapacity} sprites`);
        extra.push(`effects ${s.effectsActive} active / ${s.effectsPooled} pooled  ents ${s.entities}`);
        const b = this.buildMs;
        extra.push(`build ${this.buildTotalMs.toFixed(1)} ms (reset ${this.resetTotalMs.toFixed(1)})`);
        extra.push(` map+place ${b[BuildPhase.Map].toFixed(1)}  contours ${b[BuildPhase.Contours].toFixed(1)}`);
        extra.push(` physics ${b[BuildPhase.Physics].toFixed(1)}  visuals ${b[BuildPhase.Visuals].toFixed(1)}`);
        extra.push('* CPU submit only  ** frame - CPU = GPU/vsync wait');
        this.text.textContent = lines.join('\n');
        this.counters.textContent = extra.join('\n');
    }
}
