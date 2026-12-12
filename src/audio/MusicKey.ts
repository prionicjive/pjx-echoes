// Musical keys (#211): the game's sounds are written in scale tones (root, third, fifth...), not
// note names, so the whole set moves to any key: `AudioConfig.key` is the game's key (the owner's pick), and the
// sound audition page (`/audio.html`) tries others with its key picker. Pure.
//
// Tones, all inside the key's pentatonic (major: 1 2 3 5 6, minor: 1 ♭3 4 5 ♭7), so they never clash with it:
//   R root · T third (major 3 / minor ♭3) · F fifth · C colour (major 2 / minor 4) · S sixth / seventh (major 6 /
//   minor ♭7) · M the relative major's root (major: the root, minor: the ♭3). The Sentry climb is a major pentatonic
//   from its sample's pitch (`sentryPickupRate()`), so a Sentry rooted on M climbs inside the key in both modes.
// A note is a tone and a register, `F5`; the register is the root's octave (C-based, with the root kept within
// C-5..C+6 semitones so registers sit at the same height in every key).

export const TONICS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;
export type Tonic = (typeof TONICS)[number];
export type Mode = 'major' | 'minor';

export interface MusicKey {
    readonly tonic: Tonic;
    readonly mode: Mode;
}

export type Tone = 'R' | 'T' | 'F' | 'C' | 'S' | 'M';

const PENTATONIC: Record<Mode, readonly number[]> = { major: [0, 2, 4, 7, 9], minor: [0, 3, 5, 7, 10] };

/** Semitones above the root of each tone. */
const TONE_SEMIS: Record<Mode, Record<Tone, number>> = {
    major: { R: 0, C: 2, T: 4, F: 7, S: 9, M: 0 },
    minor: { R: 0, T: 3, C: 5, F: 7, S: 10, M: 3 },
};

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const pitchClass = (tonic: Tonic): number => TONICS.indexOf(tonic);

/** MIDI number of the root in register `octave` (Db4 = 61, B4 = 59: the root sits within C-5..C+6). */
function rootMidi(key: MusicKey, octave: number): number {
    const pc = pitchClass(key.tonic);
    return 12 * (octave + 1) + (((pc + 5) % 12) - 5);
}

/** MIDI number of a tone note such as `F5` (the fifth, register 5), plus `shift` semitones. Throws on a malformed note. */
export function toneMidi(key: MusicKey, note: string, shift = 0): number {
    const m = /^([RTFCSM])(-?\d)$/.exec(note);
    if (!m) throw new Error(`bad tone note: ${note}`);
    return rootMidi(key, Number(m[2])) + TONE_SEMIS[key.mode][m[1] as Tone] + shift;
}

export const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);

/** Whether a (whole) MIDI note is in the key's pentatonic. */
export function inKey(key: MusicKey, midi: number): boolean {
    const rel = (((Math.round(midi) - pitchClass(key.tonic)) % 12) + 12) % 12;
    return PENTATONIC[key.mode].includes(rel);
}

/** The nearest whole MIDI note to a fractional `midi` whose pitch class is the key's `tone`; a tie goes down. */
export function nearestTone(key: MusicKey, midi: number, tone: Tone): number {
    const pc = (pitchClass(key.tonic) + TONE_SEMIS[key.mode][tone]) % 12;
    const floor = Math.floor(midi);
    const below = floor - ((((floor - pc) % 12) + 12) % 12);
    return midi - below <= below + 12 - midi ? below : below + 12;
}

export const rateBetween = (fromMidi: number, toMidi: number): number => Math.pow(2, (toMidi - fromMidi) / 12);

/** Flat spelling for flat keys (F major, D / G / C / F minor and every tonic spelled with ♭), sharps otherwise. */
function usesFlats(key: MusicKey): boolean {
    if (key.tonic.endsWith('b')) return true;
    return key.mode === 'major' ? key.tonic === 'F' : ['D', 'G', 'C', 'F'].includes(key.tonic);
}

const pretty = (s: string): string => s.replace('b', '♭').replace('#', '♯');

/** `F#5`-style name of a MIDI note, spelled for the key. */
export function noteName(key: MusicKey, midi: number): string {
    const n = Math.round(midi);
    const names = usesFlats(key) ? FLATS : SHARPS;
    return `${pretty(names[((n % 12) + 12) % 12])}${Math.floor(n / 12) - 1}`;
}

export const keyLabel = (key: MusicKey): string => `${pretty(key.tonic)} ${key.mode}`;

/** The key's pentatonic, spelled, e.g. `B D E F♯ A`. */
export function scaleLabel(key: MusicKey): string {
    const root = rootMidi(key, 4);
    return PENTATONIC[key.mode].map(s => noteName(key, root + s).replace(/-?\d+$/, '')).join(' ');
}

/** Reads a saved key, or null if it is not one. */
export function parseKey(raw: unknown): MusicKey | null {
    if (!raw || typeof raw !== 'object') return null;
    const { tonic, mode } = raw as { tonic?: unknown; mode?: unknown };
    if (typeof tonic !== 'string' || !(TONICS as readonly string[]).includes(tonic)) return null;
    if (mode !== 'major' && mode !== 'minor') return null;
    return { tonic: tonic as Tonic, mode };
}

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
