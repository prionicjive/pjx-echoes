// Pure (no PIXI / GSAP / DOM): the low-light warning. Once the player's light (their health) drops below a threshold,
// it gutters (irregular dips in its radius and alpha) and the screen edges pulse, both stronger and quicker as it
// nears out. Player steps it once per frame and applies the result; the HUD draws the edge pulse.

export interface LowLightTuning {
    /** Base radius (meters) below which the warning starts; it is full strength at 0. */
    threshold: number;
    gutter: {
        /** Deepest alpha dip near out (0.6 = alpha falls to 40%). */
        maxDip: number;
        /** Share of the dip the radius takes (the light shrinks a little, dims a lot). */
        radiusShare: number;
        /** How much of the time it can be dipping near out: 0 never, 1 always. */
        busyness: number;
    };
    pulse: {
        /** Edge pulses per second just below the threshold, and near out. */
        minHz: number;
        maxHz: number;
        /** Edge vignette opacity at the top of a pulse near out. */
        maxAlpha: number;
    };
}

/** How low the light is: 0 at or above the threshold, rising linearly to 1 at 0 (NaN and negatives count as out). */
export function lowLightLevel(base: number, threshold: number): number {
    if (!(threshold > 0)) return 0;
    if (!(base > 0)) return 1;
    return base >= threshold ? 0 : 1 - base / threshold;
}

/**
 * Gutter dip at `time` seconds for a light this low (0..1 each): 0 while the light is fine. An irregular,
 * deterministic signal (three incommensurate sines) gated so dips are rare and shallow just below the threshold and
 * frequent and deep near out.
 */
export function gutterDip(time: number, level: number, tuning: Readonly<LowLightTuning['gutter']>): number {
    if (!(level > 0)) return 0;
    const l = Math.min(1, level);
    const n = (Math.sin(time * 7.3) + Math.sin(time * 11.9 + 1.7) + Math.sin(time * 4.1 + 0.4)) / 3; // -1..1
    const gate = 1 - l * tuning.busyness;
    if (n <= gate) return 0;
    return Math.min(1, (n - gate) / (1 - gate)) * l * tuning.maxDip;
}

/** The warning's running state: seconds since it started, and the edge pulse's phase in cycles. */
export interface LowLightState {
    time: number;
    phase: number;
}

export function createLowLight(): LowLightState {
    return { time: 0, phase: 0 };
}

/** One frame's output: radius / alpha multipliers for the light (1 = untouched) and the edge vignette's opacity. */
export interface LowLightFrame {
    radiusMul: number;
    alphaMul: number;
    edgeAlpha: number;
}

/**
 * Advances the warning by `dt` seconds for a light of base radius `base`, writing into `out` (allocation-free). Above
 * the threshold everything is neutral and the clocks rest at 0, so every warning starts the same way.
 */
export function stepLowLight(s: LowLightState, dt: number, base: number, t: Readonly<LowLightTuning>, out: LowLightFrame): LowLightFrame {
    const level = lowLightLevel(base, t.threshold);
    if (level === 0) {
        s.time = s.phase = 0;
        out.radiusMul = out.alphaMul = 1;
        out.edgeAlpha = 0;
        return out;
    }
    const step = dt > 0 ? dt : 0;
    s.time += step;
    s.phase = (s.phase + step * (t.pulse.minHz + (t.pulse.maxHz - t.pulse.minHz) * level)) % 1;

    const dip = gutterDip(s.time, level, t.gutter);
    out.alphaMul = 1 - dip;
    out.radiusMul = 1 - dip * t.gutter.radiusShare;
    // A soft swell (0 at the start of a cycle): squared so the dark between pulses lasts
    const wave = 0.5 - 0.5 * Math.cos(2 * Math.PI * s.phase);
    out.edgeAlpha = t.pulse.maxAlpha * level * level * wave * wave;
    return out;
}
