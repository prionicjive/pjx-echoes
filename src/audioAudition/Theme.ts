// Sound audition (#211): the musical key every candidate sound is written in. Pure.
//
// The music track (public/audio/music/main.mp3) reads as F minor / D♭ major: its strongest pitch classes are F, A♭,
// B♭, C, D♭, E♭ and G♭, and E, A, G, D and B are nearly absent (chroma read, 2026-12-12). Reward sounds use the
// D♭ major pentatonic (D♭ E♭ F A♭ B♭), which never clashes with it; harm sounds may add one out-of-key note on purpose.

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/** Pitch classes (C = 0) of the D♭ major pentatonic: D♭ E♭ F A♭ B♭. */
const KEY_PENTATONIC = [1, 3, 5, 8, 10] as const;

/** MIDI number of a note name such as `Db5`, `F#3` or `A4` (A4 = 69). Throws on a malformed name. */
export function midiOf(note: string): number {
    const m = /^([A-G])(#|b)?(-?\d)$/.exec(note);
    if (!m) throw new Error(`bad note name: ${note}`);
    const base = NOTE_NAMES.indexOf(m[1] as (typeof NOTE_NAMES)[number]);
    const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    return 12 * (Number(m[3]) + 1) + base + accidental;
}

const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

export const hzOf = (note: string): number => midiToHz(midiOf(note));

/** Whether a (whole) MIDI note is in the D♭ major pentatonic. */
export function inKey(midi: number): boolean {
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    return (KEY_PENTATONIC as readonly number[]).includes(pc);
}

/** Playback rate that moves a sample whose main pitch is `midi` (fractional) to the key note `target`. */
export const retuneRate = (midi: number, target: string): number => Math.pow(2, (midiOf(target) - midi) / 12);

/** Seeded PRNG (mulberry32): the noise and reverb tails render the same on every machine, so a baked file matches what was auditioned. */
export function seededRandom(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
