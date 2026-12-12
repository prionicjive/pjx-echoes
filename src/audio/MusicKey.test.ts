import { describe, expect, it } from 'vitest';
import { AudioConfig } from '../config/AudioConfig';
import { inKey, keyLabel, midiToHz, nearestTone, noteName, parseKey, rateBetween, scaleLabel, seededRandom, toneMidi, type MusicKey } from './MusicKey';

const B_MINOR: MusicKey = { tonic: 'B', mode: 'minor' };
const DB_MAJOR: MusicKey = { tonic: 'Db', mode: 'major' };

describe('MusicKey', () => {
    it('the game key is F minor (owner, 2026-12-12: matches the music track)', () => {
        expect(keyLabel(AudioConfig.key)).toBe('F minor');
        expect(scaleLabel(AudioConfig.key)).toBe('F A♭ B♭ C E♭');
        expect(scaleLabel(DB_MAJOR)).toBe('D♭ E♭ F A♭ B♭');
        expect(scaleLabel({ tonic: 'D', mode: 'minor' })).toBe('D F G A C');
    });

    it('places tones: registers sit at the same height in every key', () => {
        expect(noteName(B_MINOR, toneMidi(B_MINOR, 'R4'))).toBe('B3');
        expect(noteName(DB_MAJOR, toneMidi(DB_MAJOR, 'R4'))).toBe('D♭4');
        expect(noteName(B_MINOR, toneMidi(B_MINOR, 'F5'))).toBe('F♯5');
        expect(noteName(B_MINOR, toneMidi(B_MINOR, 'T5'))).toBe('D5');
        expect(noteName(B_MINOR, toneMidi(B_MINOR, 'M6'))).toBe('D6');
        expect(noteName(DB_MAJOR, toneMidi(DB_MAJOR, 'M6'))).toBe('D♭6');
        expect(toneMidi(B_MINOR, 'F4', -1)).toBe(toneMidi(B_MINOR, 'F4') - 1);
        expect(() => toneMidi(B_MINOR, 'X4')).toThrow();
        expect(midiToHz(69)).toBe(440);
    });

    it('every tone is in the key, in all 24 keys', () => {
        for (const tonic of ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const) {
            for (const mode of ['major', 'minor'] as const) {
                const key = { tonic, mode };
                for (const t of 'RTFCSM') expect(inKey(key, toneMidi(key, `${t}4`)), `${tonic} ${mode} ${t}`).toBe(true);
            }
        }
        expect(inKey(B_MINOR, 72)).toBe(false); // C
    });

    it('finds the nearest tone up or down (a tie goes down)', () => {
        expect(noteName(B_MINOR, nearestTone(B_MINOR, 78.52, 'F'))).toBe('F♯5'); // the LIDAR file
        expect(noteName(B_MINOR, nearestTone(B_MINOR, 93, 'M'))).toBe('D7'); // the Sentry file, A6: +5
        expect(noteName(B_MINOR, nearestTone(B_MINOR, 76, 'R'))).toBe('B4'); // the switch, E5: -5
        expect(nearestTone(DB_MAJOR, 64, 'F')).toBe(68); // E4 -> Ab4 (+4) over Ab3 (-8)
        expect(nearestTone({ tonic: 'C', mode: 'major' }, 66, 'R')).toBe(60); // F#4: C4 and C5 tie, down wins
        expect(rateBetween(69, 81)).toBe(2);
    });

    it('parses a saved key defensively', () => {
        expect(parseKey({ tonic: 'B', mode: 'minor' })).toEqual(B_MINOR);
        expect(parseKey({ tonic: 'H', mode: 'minor' })).toBeNull();
        expect(parseKey({ tonic: 'B', mode: 'dorian' })).toBeNull();
        expect(parseKey(null)).toBeNull();
    });

    it('seeded noise repeats', () => {
        const a = seededRandom(5);
        const b = seededRandom(5);
        const xs = Array.from({ length: 5 }, () => a());
        expect(xs).toEqual(Array.from({ length: 5 }, () => b()));
        expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
    });
});
