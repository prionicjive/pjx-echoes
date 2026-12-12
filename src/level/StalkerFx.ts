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

/** The body's drawn scale after `wounds` HP lost: smaller per wound, never below a third. */
export function woundScale(wounds: number, shrinkPerWound: number): number {
    return Math.max(1 / 3, 1 - shrinkPerWound * Math.max(0, wounds));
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
