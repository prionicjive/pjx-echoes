// Sound audition (#211): which candidates each sound gets, in a given key. Pure.
import type { SfxName } from '../config/AudioConfig';
import { nearestTone, noteName, rateBetween, type MusicKey, type Tone } from '../audio/MusicKey';

export type FamilyId = 'sonar' | 'crystal' | 'analog';
export type VariantId = 'current' | 'retuned' | FamilyId;

export interface FamilyInfo {
    id: FamilyId;
    label: string;
    blurb: string;
}

/** The three synthesized families. Picking one family for every sound gives a set that matches by construction. */
export const FAMILIES: readonly FamilyInfo[] = [
    { id: 'sonar', label: 'Sonar', blurb: 'Pure sine pings in a large, dark cave: long tails, echoes.' },
    { id: 'crystal', label: 'Crystal', blurb: 'Glassy FM bells: bright attack, shimmering, inharmonic overtones.' },
    { id: 'analog', label: 'Analog', blurb: 'Retro pulse and triangle through a closing filter, a little crunch, a tight room.' },
];

/**
 * The files the game ships today (public/audio/sfx/) and their main pitch as a fractional MIDI note, from a long
 * FFT of each file (2026-12-12), plus the tone of the key its retuned copy moves to (the nearest one, up or down):
 * the LIDAR to the fifth, the Sentry to the relative major root (so its major pentatonic climb stays in key), the
 * switch and the exit to the root. Unpitched files (a thud, a noise burst) get no retuned variant. `mapReveal` has
 * no file: its "current" is the synthesized E major chime the game plays.
 */
const SHIPPED: Readonly<Partial<Record<SfxName, { pitch?: number; tone?: Tone; note: string }>>> = {
    lidar: { pitch: 78.52, tone: 'F', note: 'a sweep around G5 / F♯5' },
    bump: { note: 'a short click, peaks above full scale (clips)' },
    torch: { note: 'a bright noise burst' },
    sting: { note: 'the torch file played backwards' },
    sentry: { pitch: 93, tone: 'M', note: 'A6 (the climb is in A major)' },
    switch: { pitch: 76, tone: 'R', note: 'C and E (C major)' },
    exit: { pitch: 52, tone: 'R', note: 'rooted on E, mostly unpitched shimmer' },
    mapReveal: { note: 'synthesized E major chime (no file)' },
};

export interface VariantInfo {
    id: VariantId;
    label: string;
    detail: string;
    /** Playback rate for the retuned file */
    rate?: number;
}

export function variantsFor(name: SfxName, key: MusicKey): VariantInfo[] {
    const out: VariantInfo[] = [];
    const shipped = SHIPPED[name];
    if (shipped) {
        out.push({ id: 'current', label: 'Current', detail: shipped.note });
        if (shipped.pitch !== undefined && shipped.tone) {
            const target = nearestTone(key, shipped.pitch, shipped.tone);
            const semis = target - shipped.pitch;
            out.push({
                id: 'retuned',
                label: 'Current, in key',
                detail: `the same file moved ${semis >= 0 ? '+' : ''}${semis.toFixed(2)} semitones to ${noteName(key, target)}`,
                rate: rateBetween(shipped.pitch, target),
            });
        }
    }
    for (const f of FAMILIES) out.push({ id: f.id, label: f.label, detail: f.blurb });
    return out;
}
