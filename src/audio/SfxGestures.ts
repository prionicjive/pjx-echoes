// Synthesized SFX (#211): what each game event sounds like, as data, in scale tones (MusicKey.ts), so it plays in
// any key. A gesture is a few notes and noise layers; a family (SfxSynth.ts) decides how a note is voiced (sine ping, glass bell, analog pulse) and how big the cave is. So
// every family plays the same melodic idea for an event, and every event in a family shares one timbre and one
// reverb: that sameness is what makes the set sound like one game. Pure.
import type { SfxName } from '../config/AudioConfig';

export interface GestureNote {
    /** Tone and register (MusicKey.ts), e.g. `F5` = the fifth in register 5 */
    note: string;
    /** Semitones off the tone: only on a `clash` note */
    shift?: number;
    /** Start, seconds from the event */
    at: number;
    /** Length of the decay, seconds */
    dur: number;
    /** 0..1 */
    gain: number;
    /** Pitch glide over `dur`, as a ratio of the start pitch (0.5 = an octave down) */
    glide?: number;
    /** Attack, seconds (default: the family's) */
    attack?: number;
    /** Deliberately out of key (harm sounds only), by `shift` */
    clash?: boolean;
}

export interface GestureNoise {
    at: number;
    dur: number;
    gain: number;
    filter: 'lowpass' | 'bandpass' | 'highpass';
    /** Filter frequency at the start and the end, Hz */
    from: number;
    to: number;
    q?: number;
    attack?: number;
}

export interface Gesture {
    /** What the event is, shown on the audition page */
    event: string;
    /** Good, neutral or harmful for the player: harm may clash with the key, rewards never do */
    mood: 'reward' | 'neutral' | 'harm';
    notes: readonly GestureNote[];
    noise?: readonly GestureNoise[];
    /** Repeating echo (the sonar ping), seconds between repeats and feedback 0..1 */
    echo?: { time: number; feedback: number; wet: number };
    /** Scales the family's reverb send (0 = dry) */
    space?: number;
    /** Render length, seconds (the tail is cut with a short fade) */
    length: number;
}

export const GESTURES: Readonly<Record<SfxName, Gesture>> = {
    lidar: {
        event: 'LIDAR pulse fired',
        mood: 'neutral',
        notes: [
            { note: 'F5', at: 0, dur: 1.2, gain: 0.9, glide: 0.985 },
            { note: 'F4', at: 0, dur: 0.5, gain: 0.25 },
        ],
        noise: [{ at: 0, dur: 0.025, gain: 0.12, filter: 'highpass', from: 4000, to: 4000 }],
        echo: { time: 0.34, feedback: 0.42, wet: 0.45 },
        space: 1,
        length: 3,
    },
    bump: {
        event: 'Hit a cave wall',
        mood: 'neutral',
        notes: [{ note: 'R2', at: 0, dur: 0.16, gain: 1, glide: 0.6, attack: 0.002 }],
        noise: [{ at: 0, dur: 0.07, gain: 0.5, filter: 'lowpass', from: 900, to: 200, attack: 0.001 }],
        space: 0.3,
        length: 0.6,
    },
    torch: {
        event: 'Torch picked up (light grows)',
        mood: 'reward',
        notes: [
            { note: 'R4', at: 0, dur: 0.7, gain: 0.6, glide: 1.335, attack: 0.04 },
            { note: 'F4', at: 0.09, dur: 0.8, gain: 0.45, attack: 0.03 },
        ],
        noise: [{ at: 0, dur: 0.45, gain: 0.22, filter: 'bandpass', from: 700, to: 2600, q: 1.2, attack: 0.06 }],
        space: 0.7,
        length: 1.6,
    },
    sting: {
        event: "A Stalker's touch (light lost)",
        mood: 'harm',
        notes: [
            { note: 'F4', at: 0, dur: 0.5, gain: 0.6, glide: 0.75, attack: 0.004 },
            { note: 'F4', shift: -1, at: 0, dur: 0.5, gain: 0.5, glide: 0.75, attack: 0.004, clash: true },
        ],
        noise: [{ at: 0, dur: 0.3, gain: 0.18, filter: 'highpass', from: 5000, to: 2500, attack: 0.002 }],
        space: 0.6,
        length: 1.3,
    },
    sentry: {
        event: 'Sentry picked up (climbs a pentatonic per pickup, from the relative major root)',
        mood: 'reward',
        notes: [
            { note: 'M6', at: 0, dur: 0.9, gain: 0.8 },
            { note: 'F6', at: 0, dur: 0.4, gain: 0.2 },
        ],
        echo: { time: 0.17, feedback: 0.25, wet: 0.25 },
        space: 0.8,
        length: 1.8,
    },
    switch: {
        event: 'Switch pressed (exit gate opens)',
        mood: 'reward',
        notes: [
            { note: 'R5', at: 0, dur: 0.25, gain: 0.7, attack: 0.002 },
            { note: 'F5', at: 0.09, dur: 0.7, gain: 0.7, attack: 0.002 },
        ],
        noise: [{ at: 0, dur: 0.015, gain: 0.35, filter: 'bandpass', from: 2200, to: 2200, q: 2, attack: 0.001 }],
        space: 0.6,
        length: 1.6,
    },
    exit: {
        event: 'Reached the exit',
        mood: 'reward',
        notes: [
            { note: 'R4', at: 0, dur: 2.2, gain: 0.5, attack: 0.03 },
            { note: 'F4', at: 0.15, dur: 2.0, gain: 0.45, attack: 0.03 },
            { note: 'R5', at: 0.3, dur: 1.9, gain: 0.45, attack: 0.03 },
            { note: 'T5', at: 0.45, dur: 1.8, gain: 0.4, attack: 0.03 },
            { note: 'F5', at: 0.6, dur: 1.8, gain: 0.35, attack: 0.03 },
        ],
        space: 1.2,
        length: 4,
    },
    mapReveal: {
        event: 'All Sentries found: cave borders revealed',
        mood: 'reward',
        notes: [
            { note: 'R5', at: 0, dur: 1.2, gain: 0.55 },
            { note: 'T5', at: 0.12, dur: 1.2, gain: 0.5 },
            { note: 'F5', at: 0.24, dur: 1.2, gain: 0.5 },
            { note: 'R6', at: 0.36, dur: 1.5, gain: 0.45 },
        ],
        space: 1.1,
        length: 3.4,
    },
    stalkerHit: {
        event: 'A LIDAR pulse hit a Stalker',
        mood: 'harm',
        notes: [
            { note: 'S2', at: 0, dur: 0.35, gain: 0.8, glide: 0.7, attack: 0.003 },
            { note: 'S2', shift: 6, at: 0, dur: 0.3, gain: 0.4, glide: 0.7, attack: 0.003, clash: true },
        ],
        noise: [{ at: 0, dur: 0.2, gain: 0.35, filter: 'bandpass', from: 900, to: 300, q: 3, attack: 0.002 }],
        space: 0.6,
        length: 1.2,
    },
    stalkerDeath: {
        event: 'A Stalker died (the walls around it are mapped)',
        mood: 'reward',
        notes: [
            { note: 'F4', at: 0, dur: 1.6, gain: 0.6, glide: 0.25, attack: 0.005 },
            { note: 'C4', at: 0.04, dur: 1.6, gain: 0.4, glide: 0.25, attack: 0.005 },
            { note: 'R6', at: 0.55, dur: 1.4, gain: 0.25, attack: 0.02 },
        ],
        noise: [{ at: 0, dur: 1.3, gain: 0.35, filter: 'lowpass', from: 3500, to: 180, attack: 0.005 }],
        space: 1.2,
        length: 3.5,
    },
    lightOut: {
        event: 'The light went out (the cave restarts)',
        mood: 'harm',
        notes: [
            { note: 'T4', at: 0, dur: 1.8, gain: 0.5, glide: 0.84, attack: 0.15 },
            { note: 'R3', at: 0, dur: 2.4, gain: 0.45, attack: 0.25 },
        ],
        noise: [{ at: 0, dur: 1.4, gain: 0.15, filter: 'lowpass', from: 1400, to: 150, attack: 0.2 }],
        space: 1.3,
        length: 4,
    },
    menuTick: {
        event: 'Menu cursor moved (keyboard / gamepad, #143)',
        mood: 'neutral',
        notes: [{ note: 'F6', at: 0, dur: 0.07, gain: 0.5, attack: 0.002 }],
        noise: [{ at: 0, dur: 0.01, gain: 0.12, filter: 'highpass', from: 5000, to: 5000, attack: 0.001 }],
        space: 0.25,
        length: 0.4,
    },
};
