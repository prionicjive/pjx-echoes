import { Config } from '../config/Config.ts';

/**
 * Pure text for the `?debug` overlay (dev/DebugOverlay): the game-state block (what the old `PIXI.Text`
 * debug overlay showed) and the toggles line the Copy button appends. No DOM / PIXI, so it is unit-tested.
 */

/** Game state sampled at 4 Hz by `sampleWorldDebug` (core/WorldDebugProbe). */
export interface DebugStateSample {
    /** Full seed of the active cave. */
    seed: string;
    /** `FlowLabels.caveDebugLine` for the active cave. */
    caveLine: string;
    /** Player sprite position (its center, world px), body velocity (m/s) and light (their health, meters); null between levels. */
    player: { x: number; y: number; vx: number; vy: number; light: number; stings: number } | null;
    /** World container offset (px). */
    camera: { x: number; y: number };
    skinName: string;
    /** Masked play on (the default; off in Full Sight). */
    masked: boolean;
    /** `AudioManager.getDebugLine()`. */
    audioLine: string;
    /** Pursuit strategy every Stalker runs ('senses' or 'alwaysKnows'). */
    stalkerStrategy: string;
    /** Each live Stalker's mode and LIDAR hits left, in spawn order. */
    stalkers: readonly { mode: string; hp: number }[];
    /** Motes collected in this cave; null until the Motes button was on. */
    motes: { collected: number; total: number } | null;
    /** Last light update: average / max wall segments per light and ray x segment tests. */
    segsPerLightAvg: number;
    segsPerLightMax: number;
    raySegmentTests: number;
    /** In-view lights that kept last frame's polygon (PERF-7). */
    reusedPolygons: number;
    /** `LightRenderPipeline.getChildRebuildCount()`: lightmap child-list rebuilds so far (should rise only when lights enter or leave). */
    lightmapRebuilds: number;
}

/** Every A/B and debug switch, so a copied reading records the setup it was taken with. */
export interface OverlayToggleState {
    bloomOn: boolean;
    crtOn: boolean;
    bloomHalf: boolean;
    lightsOn: boolean;
    hiddenLayer: string;
    wallRim: boolean;
    collisions: boolean;
    wireframe: boolean;
    mapReveal: boolean;
    stalkerAlwaysKnows: boolean;
    /** #206 A/B: the old Stalker speed (else the new) */
    stalkerOldSpeed: boolean;
    /** FEEL-7 mouse tuning */
    mouseHoverSteer: boolean;
    mouseNoSnap: boolean;
    /** #152 A/B: retained glow drawn as strokes (else the mesh) */
    glowStrokes: boolean;
    motes: boolean;
    /** Strength and style, such as `soft push`. */
    moteWaves: string;
    masked: boolean;
}

/** `12345678` -> `12,345,678`, independent of the browser locale (so tests and copied readings agree). */
export function groupThousands(n: number): string {
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

const onOff = (on: boolean) => (on ? 'on' : 'off');

/** The state block, one line per topic (the panel wraps long lines; Copy keeps them whole). */
export function debugStateLines(s: DebugStateSample): string[] {
    const ppm = Config.PixelsPerMeter;
    const p = s.player;
    const playerLine = p
        ? `player px ${Math.floor(p.x)},${Math.floor(p.y)}  tile ${Math.floor(p.x / ppm)},${Math.floor(p.y / ppm)}  vel ${p.vx.toFixed(1)},${p.vy.toFixed(1)} m/s  light ${p.light.toFixed(1)} m  stung ${p.stings}`
        : 'player n/a';
    return [
        `seed ${s.seed || 'n/a'}`,
        s.caveLine,
        playerLine,
        `camera ${Math.floor(s.camera.x)},${Math.floor(s.camera.y)}  skin ${s.skinName}  masked ${onOff(s.masked)}`,
        s.audioLine,
        `stalkers ${s.stalkers.length} (${s.stalkerStrategy})${s.stalkers.length ? ': ' + s.stalkers.map(k => `${k.mode} ${k.hp}hp`).join(', ') : ''}`,
        `segs/light avg ${s.segsPerLightAvg.toFixed(1)} max ${s.segsPerLightMax}  ray×seg ${groupThousands(s.raySegmentTests)}/frame  kept ${s.reusedPolygons}  rebuilds ${groupThousands(s.lightmapRebuilds)}`,
        ...(s.motes ? [`motes ${groupThousands(s.motes.collected)} of ${groupThousands(s.motes.total)} collected (${(100 * s.motes.collected / s.motes.total).toFixed(1)}%)`] : []),
    ];
}

/** One line with every switch (Copy only: on screen the buttons show it). */
export function togglesLine(t: OverlayToggleState): string {
    return `toggles bloom ${onOff(t.bloomOn)} ${t.bloomHalf ? 'half' : 'full'}  crt ${onOff(t.crtOn)}  lights ${onOff(t.lightsOn)}` +
        `  layer ${t.hiddenLayer === 'all' ? 'all' : '-' + t.hiddenLayer}` +
        ` | rim ${onOff(t.wallRim)}  collisions ${onOff(t.collisions)}  wireframe ${onOff(t.wireframe)}` +
        `  reveal ${onOff(t.mapReveal)}  stalker ${t.stalkerAlwaysKnows ? 'always' : 'senses'} ${t.stalkerOldSpeed ? 'old' : 'new'} speed  masked ${onOff(t.masked)}` +
        `  hover ${onOff(t.mouseHoverSteer)}  snap ${onOff(!t.mouseNoSnap)}  glow ${t.glowStrokes ? 'strokes' : 'mesh'}  motes ${onOff(t.motes)}  waves ${t.moteWaves}`;
}

/** What the Copy header records about the bundle and the device. */
export interface CopyHeaderInfo {
    /** `__BUILD_ID__`: commit, branch and environment (vite.config.ts). */
    buildId: string;
    width: number;
    height: number;
    dpr: number;
    userAgent: string;
}

/**
 * The first two lines of the Copy text: the build the reading came from (so a pasted reading always says which
 * deploy it was taken on), then the device (viewport, DPR, user agent).
 */
export function copyHeaderLines(h: CopyHeaderInfo): string[] {
    return [
        `commit ${h.buildId.trim() || 'unknown'}`,
        `debug ${h.width}x${h.height} dpr ${h.dpr} | ${h.userAgent}`,
    ];
}
