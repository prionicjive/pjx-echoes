// Stalker presence in the CRT grain (#143, JUICE-4). Pure: the nearest Stalker's distance becomes a 0..1 presence,
// eased over time, which World adds to the CRT noise amplitude (`PostFx.setNoiseBoost`).

export interface StalkerPresenceTuning {
    /** No presence beyond this distance, meters. */
    farMeters: number;
    /** Full presence at this distance or closer, meters. */
    nearMeters: number;
    /** Seconds for the eased value to cover ~63% of the way to a new target. */
    easeSeconds: number;
}

/** Target presence for the nearest Stalker at `distance` meters (Infinity = none): 0 far, 1 near, smoothstep between. */
export function presenceTarget(distance: number, t: StalkerPresenceTuning): number {
    if (!(distance < t.farMeters)) return 0;
    if (distance <= t.nearMeters) return 1;
    const x = (t.farMeters - distance) / (t.farMeters - t.nearMeters);
    return x * x * (3 - 2 * x);
}

/** Eases `current` toward `target` over `dt` seconds (frame-rate independent exponential approach). */
export function easePresence(current: number, target: number, dt: number, t: StalkerPresenceTuning): number {
    if (t.easeSeconds <= 0) return target;
    const k = 1 - Math.exp(-Math.max(0, dt) / t.easeSeconds);
    return current + (target - current) * k;
}
