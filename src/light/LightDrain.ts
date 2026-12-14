// Pure (no PIXI / GSAP / DOM): the critical-light colour drain (#255). As the player's light (their health) nears
// out, the whole picture loses its colour and dims, so it reads that losing all light ends the run; a sting gives it a
// short extra kick, so the drop reads at the moment of the hit. World steps it once per frame and hands the result to
// `PostFx.setDrain` (the `uDrain` uniform of `BloomCrtFilter`).

export interface LightDrainTuning {
    /** Light radius (meters) below which the drain starts; it is full at the radius where the light goes out. */
    startRadius: number;
    /** Share of the colour taken away at full drain (1 = greyscale). */
    saturationLoss: number;
    /** Share of the brightness taken away at full drain. */
    darken: number;
    /** Seconds for the eased drain to cover ~63% of the way to a new target, so a drop creeps in rather than pops. */
    easeSeconds: number;
    /** A sting adds this much drain at once (0..1), fading out over `stingKickSeconds`. */
    stingKick: number;
    stingKickSeconds: number;
}

/**
 * How drained the picture should be for this light: 0 at or above `startRadius`, 1 at or below `outRadius`, a
 * smoothstep between (gentle at first, steep near out). NaN counts as out. A `startRadius` at or below `outRadius`
 * gives 0 above out and 1 at out.
 */
export function drainTarget(radius: number, outRadius: number, startRadius: number): number {
    if (!(radius > outRadius)) return 1;
    if (!(startRadius > outRadius) || radius >= startRadius) return 0;
    const t = (startRadius - radius) / (startRadius - outRadius);
    return t * t * (3 - 2 * t);
}

export interface LightDrainState {
    /** The eased drain from the light's size, 0..1. */
    level: number;
    /** What is left of the last sting's kick, 0..1. */
    kick: number;
}

export function createLightDrain(): LightDrainState {
    return { level: 0, kick: 0 };
}

/** A sting: the kick starts again at full strength (never stacks past it). */
export function stingLightDrain(state: LightDrainState, tuning: Readonly<LightDrainTuning>): void {
    state.kick = Math.max(state.kick, tuning.stingKick);
}

/** One frame's output: the shader's `uDrain` (saturation loss, darken), each 0..1. */
export interface LightDrainFrame {
    saturation: number;
    darken: number;
}

/**
 * Steps the drain by `dt` seconds toward the target for `radius` and returns this frame's amounts (written into `out`,
 * so no allocation per frame). A non-positive or NaN `dt` leaves the state as it is.
 */
export function stepLightDrain(
    state: LightDrainState,
    dt: number,
    radius: number,
    outRadius: number,
    tuning: Readonly<LightDrainTuning>,
    out: LightDrainFrame,
): LightDrainFrame {
    if (dt > 0) {
        const target = drainTarget(radius, outRadius, tuning.startRadius);
        const k = tuning.easeSeconds > 0 ? 1 - Math.exp(-dt / tuning.easeSeconds) : 1;
        state.level += (target - state.level) * k;
        if (state.level < 1e-4) state.level = 0;
        const fade = tuning.stingKickSeconds > 0 && tuning.stingKick > 0 ? (dt / tuning.stingKickSeconds) * tuning.stingKick : 1;
        state.kick = Math.max(0, state.kick - fade);
    }
    const amount = Math.min(1, state.level + state.kick);
    out.saturation = amount * tuning.saturationLoss;
    out.darken = amount * tuning.darken;
    return out;
}
