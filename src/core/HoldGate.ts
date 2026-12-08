// Pure (no DOM / GSAP): when a transition card's hold may be skipped.

/**
 * True when a hold that started at `startedAtMs` may be skipped at `nowMs`: only while a hold runs (`startedAtMs` not
 * null) and once `minSeconds` of it have passed, so a press made in a hurry (or still landing from the exit) cannot
 * skip a card nobody has seen. NaN times never allow it.
 */
export function canSkipHold(startedAtMs: number | null, nowMs: number, minSeconds: number): boolean {
    if (startedAtMs === null) return false;
    return (nowMs - startedAtMs) / 1000 >= minSeconds;
}
