// Pure (no PIXI / GSAP / DOM): the low-light warning. Once the player's light (their health) drops below a threshold,
// it gutters (irregular dips in its radius and alpha), more often and deeper as it nears out (deepest at the radius
// where the light goes out, `Config.Player.lightOutRadius`). Player steps it once per
// frame and applies the result to its light.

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
}

/**
 * How low the light is: 0 at or above the threshold, rising linearly to 1 at `outRadius` (where the light goes out,
 * `Config.Player.lightOutRadius`), so the gutter is deepest in the last moments before the run ends. At or below
 * `outRadius`, NaN and negatives: 1. An `outRadius` at or above the threshold (or NaN) counts as 0.
 */
export function lowLightLevel(base: number, threshold: number, outRadius = 0): number {
    if (!(threshold > 0)) return 0;
    const out = outRadius > 0 && outRadius < threshold ? outRadius : 0;
    if (!(base > out)) return 1;
    return base >= threshold ? 0 : (threshold - base) / (threshold - out);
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

/** The warning's running state: seconds since it started. */
export interface LowLightState {
    time: number;
}

export function createLowLight(): LowLightState {
    return { time: 0 };
}

/** One frame's output: radius / alpha multipliers for the light (1 = untouched). */
export interface LowLightFrame {
    radiusMul: number;
    alphaMul: number;
}

/**
 * Advances the warning by `dt` seconds for a light of base radius `base` that goes out at `outRadius`, writing into
 * `out` (allocation-free). Above the threshold it is neutral and its clock rests at 0, so every warning starts the
 * same way.
 */
export function stepLowLight(
    s: LowLightState, dt: number, base: number, outRadius: number, t: Readonly<LowLightTuning>, out: LowLightFrame,
): LowLightFrame {
    const level = lowLightLevel(base, t.threshold, outRadius);
    if (level === 0) {
        s.time = 0;
        out.radiusMul = out.alphaMul = 1;
        return out;
    }
    if (dt > 0) s.time += dt;

    const dip = gutterDip(s.time, level, t.gutter);
    out.alphaMul = 1 - dip;
    out.radiusMul = 1 - dip * t.gutter.radiusShare;
    return out;
}
