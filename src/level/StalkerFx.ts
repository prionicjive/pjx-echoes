// Pure (no PIXI): the curves behind the Stalker's hit and death effects (#184). `Stalker.update` reads the hit ones
// every frame, `StalkerFxLayer` the afterimage / collapse / flash / scorch ones. Tuning: `Config.Stalker.hitFx` and
// `deathFx`. Deterministic (no Math.random): the stutter and the wound dropouts hash the time.

export interface PunchTuning { scale: number; seconds: number }
export interface StutterTuning { hz: number; depth: number }
export interface WoundTuning { dim: number; dropHz: number; dropChancePerWound: number; dropDepth: number }

/** A fading sprite's look at one moment: alpha and scale multiplier. Written in place (no allocation per frame). */
export interface FxFrame { alpha: number; scale: number }

function clamp01(v: number): number {
    return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** A stable 0..1 hash of an integer cut (the same idea as `glowPhaseFor`). */
export function cutHash(n: number): number {
    const h = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return h - Math.floor(h);
}

/** Sprite scale multiplier `age` seconds after a hit: `scale` at once, easing (quadratic) back to 1. */
export function hitPunch(age: number, p: Readonly<PunchTuning>): number {
    if (!(age >= 0) || p.seconds <= 0 || age >= p.seconds) return 1;
    const left = 1 - age / p.seconds;
    return 1 + (p.scale - 1) * left * left;
}

export interface GlitchTuning {
    /** How long a hit's glitch lasts, seconds (strong at first, settling out). */
    seconds: number;
    /** Glitch cuts a second: each cut jumps to a new distortion. */
    hz: number;
    /** Largest jump of the body, meters (vertical jumps are half). */
    offset: number;
    /** Largest horizontal stretch (0.5 = 50% wider, and thinner to match). */
    stretch: number;
    /** Largest red / cyan split either side of the body, meters. */
    split: number;
    /** Share of cuts that snap back clean (the stutter between jumps). */
    cleanShare: number;
    /** The body is cut into this many horizontal slices that shift sideways on their own (the tear). */
    slices: number;
    /** Largest sideways shift of one slice, meters; a cut shifts about half the slices. */
    sliceShift: number;
    /** Wounded tics after the stun: cuts a second, chance per cut per wound, and their strength (0..1). */
    tic: { hz: number; chancePerWound: number; strength: number };
}

/** A glitch's distortion this frame, written in place: offset (meters), scale multipliers, split (meters). */
export interface GlitchFrame {
    dx: number; dy: number; sx: number; sy: number; split: number;
    /** The glitch cut and its strength (0 = clean), for `sliceShift`. */
    cut: number; strength: number;
}

function writeGlitch(cut: number, salt: number, strength: number, g: Readonly<GlitchTuning>, out: GlitchFrame): void {
    const base = cut * 5 + salt;
    out.cut = cut;
    if (strength <= 0 || cutHash(base) < g.cleanShare) {
        out.dx = out.dy = out.split = out.strength = 0;
        out.sx = out.sy = 1;
        return;
    }
    out.strength = strength;
    const sign = (h: number) => h * 2 - 1;
    out.dx = sign(cutHash(base + 1)) * g.offset * strength;
    out.dy = sign(cutHash(base + 2)) * g.offset * 0.5 * strength;
    const stretch = sign(cutHash(base + 3)) * g.stretch * strength;
    out.sx = 1 + stretch;
    out.sy = 1 - stretch * 0.5;
    out.split = g.split * strength * (0.5 + 0.5 * cutHash(base + 4));
}

/**
 * The glitch shake `age` seconds after a hit (`salt` keeps two Stalkers out of step): the body jumps, stretches and
 * splits red / cyan on each cut, strongest at the hit and settling out over `seconds`; some cuts snap back clean.
 * Not the camera shake (that stays the sting's): only the Stalker is distorted. False once it is over.
 */
export function hitGlitch(age: number, salt: number, g: Readonly<GlitchTuning>, out: GlitchFrame): boolean {
    if (!(age >= 0) || age >= g.seconds || g.hz <= 0) {
        writeGlitch(0, salt, 0, g, out);
        return false;
    }
    const u = age / g.seconds;
    const cut = Math.floor(age * g.hz);
    // The first cut always glitches: the hit lands on a distortion, never a clean frame
    writeGlitch(cut, salt, 1 - u * u, cut === 0 ? { ...g, cleanShare: 0 } : g, out);
    return true;
}

/**
 * How far slice `slice` is torn sideways on a glitch frame, meters: about half the slices shift on each cut, each
 * its own way, so the body reads as a corrupted image. 0 on a clean frame.
 */
export function sliceShift(frame: Readonly<GlitchFrame>, slice: number, salt: number, g: Readonly<GlitchTuning>): number {
    if (frame.strength <= 0) return 0;
    const base = frame.cut * 31 + slice * 7 + salt + 101;
    if (cutHash(base) < 0.45) return 0;
    return (cutHash(base + 1) * 2 - 1) * g.sliceShift * frame.strength;
}

/** A wounded Stalker's occasional tic at `time` seconds (more often per wound); clean when unhurt. */
export function woundGlitch(time: number, wounds: number, salt: number, g: Readonly<GlitchTuning>, out: GlitchFrame): boolean {
    const cut = Math.floor(time * g.tic.hz);
    const on = wounds > 0 && cutHash(cut * 3 + salt + 7) < g.tic.chancePerWound * wounds;
    writeGlitch(cut, salt, on ? g.tic.strength : 0, on ? { ...g, cleanShare: 0 } : g, out);
    return on;
}

/** Whether the stun's stutter is on an "on" cut `age` seconds into it: the first cut is always on (the flash). */
export function stutterOn(age: number, s: Readonly<StutterTuning>): boolean {
    if (!(age >= 0) || s.hz <= 0) return true;
    const cut = Math.floor(age * s.hz);
    return cut === 0 || cutHash(cut) >= 0.4;
}

/** Halo multiplier through the stun: 1 on an on cut, `1 - depth` on an off cut. */
export function stutterGlow(age: number, s: Readonly<StutterTuning>): number {
    return stutterOn(age, s) ? 1 : 1 - s.depth;
}

/**
 * Halo multiplier for a Stalker that has lost `wounds` HP, at `time` seconds (any running clock): dimmer per wound,
 * and on some cuts (more often per wound) it drops out briefly, so a hurt Stalker's glow sputters. 1 when unhurt.
 */
export function woundGlow(time: number, wounds: number, w: Readonly<WoundTuning>): number {
    if (wounds <= 0) return 1;
    const dim = Math.max(0, 1 - w.dim * wounds);
    const cut = Math.floor(time * w.dropHz);
    const drop = cutHash(cut + 1000 * wounds) < w.dropChancePerWound * wounds;
    return drop ? dim * (1 - w.dropDepth) : dim;
}

/** The afterimage `age` seconds after the hit: alpha fades out (ease-out), scale grows 1 → `growTo`. False when done. */
export function afterimageAt(age: number, a: Readonly<{ seconds: number; alpha: number; growTo: number }>, out: FxFrame): boolean {
    if (!(age >= 0) || age >= a.seconds) return false;
    const u = age / a.seconds;
    out.alpha = a.alpha * (1 - u) * (1 - u);
    out.scale = 1 + (a.growTo - 1) * (1 - (1 - u) * (1 - u));
    return true;
}

/**
 * The death collapse `age` seconds in: the husk shrinks (ease-in, it accelerates inward) to `collapseScale` and turns
 * white-hot (`out.alpha` doubles as the white mix, 0..1). False once it is over: the burst lands then.
 */
export function collapseAt(age: number, d: Readonly<{ collapseSeconds: number; collapseScale: number }>, out: FxFrame): boolean {
    if (!(age >= 0) || age >= d.collapseSeconds) return false;
    const u = clamp01(age / d.collapseSeconds);
    const k = u * u * u;
    out.scale = 1 + (d.collapseScale - 1) * k;
    out.alpha = clamp01(u * 1.6);
    return true;
}

/** The core flash `age` seconds after the burst: scale 0 → 1 (ease-out), alpha `alpha` → 0. False when done. */
export function flashAt(age: number, f: Readonly<{ seconds: number; alpha: number }>, out: FxFrame): boolean {
    if (!(age >= 0) || age >= f.seconds) return false;
    const u = age / f.seconds;
    out.scale = 1 - (1 - u) * (1 - u) * (1 - u);
    out.alpha = f.alpha * (1 - u);
    return true;
}

/** The scorch `age` seconds after the burst: full size, alpha holding a moment then fading smoothly. False when done. */
export function scorchAt(age: number, s: Readonly<{ seconds: number; alpha: number }>, out: FxFrame): boolean {
    if (!(age >= 0) || age >= s.seconds) return false;
    const u = age / s.seconds;
    const fade = u < 0.15 ? 1 : 1 - (u - 0.15) / 0.85;
    out.scale = 1;
    out.alpha = s.alpha * fade * fade * (3 - 2 * fade);
    return true;
}

/** The particle `emitAngle` (degrees, the emitter's y-up convention) pointing from (ox, oy) through (x, y). */
export function awayAngleDegrees(ox: number, oy: number, x: number, y: number): number {
    const dx = x - ox, dy = y - oy;
    if (dx === 0 && dy === 0) return 0;
    return (-Math.atan2(dy, dx) * 180) / Math.PI;
}
