/** Semitone offsets of the major pentatonic within one octave. */
const PENTATONIC = [0, 2, 4, 7, 9] as const;

/** Semitones of pentatonic degree `d` (0 = the root; negative degrees go down, 5 = an octave up). */
export function pentatonicSemitones(d: number): number {
    const octave = Math.floor(d / PENTATONIC.length);
    const step = d - octave * PENTATONIC.length;
    return 12 * octave + PENTATONIC[step];
}

/**
 * Playback rate for the `collected`-th Sentry pickup of a cave that needs `target` (#136): the climb ends on
 * `topDegree` at the last pickup and never starts below `lowestDegree`. No target (a room without a reveal, or a
 * pickup past it) plays the sample as recorded. Pure.
 */
export function sentryPickupRate(
    collected: number,
    target: number,
    pitch: { readonly topDegree: number; readonly lowestDegree: number },
): number {
    if (target <= 0 || collected <= 0 || collected > target) return 1;
    const degree = Math.max(pitch.lowestDegree, pitch.topDegree - (target - collected));
    return Math.pow(2, pentatonicSemitones(degree) / 12);
}
