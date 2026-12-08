// Pure (no PIXI): the Stalker's breathing glow (#122). `Stalker.update` feeds it the brain's mode and the frame time
// and draws the halo from the result; tests pin the shape. No Math.random: the phase starts from the spawn point.
import type { StalkerMode } from './StalkerBrain';

/** An alpha range and a breathing tempo. */
export interface GlowBand {
    min: number;
    max: number;
    /** Multiplies `breathHz`. */
    tempo: number;
}

/** `Config.Stalker.glow` (only the fields the maths reads). */
export interface GlowTuning {
    breathHz: number;
    calm: GlowBand;
    hunt: GlowBand;
    stunned: number;
    swell: number;
    ease: number;
}

/** One Stalker's glow: advanced by `stepGlow`, read as `alpha` and `scale`. */
export interface GlowState {
    /** Breath phase, radians. */
    phase: number;
    /** The eased alpha range and tempo (they glide to the new mode's instead of jumping). */
    min: number;
    max: number;
    tempo: number;
    /** Output: halo alpha, 0..1. */
    alpha: number;
    /** Output: halo scale multiplier, 1..`swell`. */
    scale: number;
}

const TAU = Math.PI * 2;

/** The band a mode breathes in: hunting and searching are `hunt`, the rest (idle: wandering; retreat) `calm`. */
export function glowBand(mode: StalkerMode, cfg: Readonly<GlowTuning>): Readonly<GlowBand> {
    return mode === 'hunt' || mode === 'search' ? cfg.hunt : cfg.calm;
}

/**
 * A breath, 0..1, at `phase` radians: a quick rise and a slow fall (a second harmonic skews it), so it reads as
 * breathing rather than a metronome. 0 at the bottom of each breath, 1 at its top.
 */
export function breath(phase: number): number {
    const s = Math.sin(phase) + 0.3 * Math.sin(2 * phase);
    // Normalised by the curve's exact range, so the output always spans 0..1
    return Math.min(1, Math.max(0, (s - BREATH_MIN) / (BREATH_MAX - BREATH_MIN)));
}

// Extremes of sin(p) + 0.3 sin(2p), sampled finely once (the second harmonic skews the breath: quick rise, slow fall).
const [BREATH_MIN, BREATH_MAX] = (() => {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 4096; i++) {
        const p = (i / 4096) * TAU;
        const s = Math.sin(p) + 0.3 * Math.sin(2 * p);
        lo = Math.min(lo, s);
        hi = Math.max(hi, s);
    }
    return [lo, hi];
})();

/** A deterministic start phase from the spawn point, so Stalkers never breathe in step. */
export function glowPhaseFor(x: number, y: number): number {
    const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return (h - Math.floor(h)) * TAU;
}

/** A fresh glow at rest in the calm band. */
export function createGlow(phase: number, cfg: Readonly<GlowTuning>): GlowState {
    const state: GlowState = { phase, min: cfg.calm.min, max: cfg.calm.max, tempo: cfg.calm.tempo, alpha: 0, scale: 1 };
    stepGlow(state, 'idle', 0, cfg);
    return state;
}

/** Advances the glow by `dt` seconds in `mode`: eases its band toward the mode's, breathes, writes alpha and scale. */
export function stepGlow(state: GlowState, mode: StalkerMode, dt: number, cfg: Readonly<GlowTuning>): void {
    const step = dt > 0 && Number.isFinite(dt) ? dt : 0;
    const band = glowBand(mode, cfg);
    const k = cfg.ease > 0 ? 1 - Math.exp(-step / cfg.ease) : 1;
    state.min += (band.min - state.min) * k;
    state.max += (band.max - state.max) * k;
    state.tempo += (band.tempo - state.tempo) * k;
    state.phase = (state.phase + step * cfg.breathHz * state.tempo * TAU) % TAU;

    const b = breath(state.phase);
    state.alpha = mode === 'stunned' ? cfg.stunned : state.min + (state.max - state.min) * b;
    state.scale = 1 + (cfg.swell - 1) * b;
}
