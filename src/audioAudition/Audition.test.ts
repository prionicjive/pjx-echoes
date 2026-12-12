import { describe, expect, it } from 'vitest';
import { AudioConfig, type SfxName } from '../config/AudioConfig';
import { GESTURES } from './Gestures';
import { formatPicks, parsePicks } from './Picks';
import { hzOf, inKey, midiOf, retuneRate, seededRandom } from './Theme';
import { variantsFor } from './Variants';
import { encodeWav } from './Wav';

const NAMES = Object.keys(AudioConfig.sfx) as SfxName[];

describe('Theme (the D♭ major pentatonic the music sits on)', () => {
    it('names notes', () => {
        expect(midiOf('A4')).toBe(69);
        expect(midiOf('Db5')).toBe(73);
        expect(midiOf('C#5')).toBe(73);
        expect(hzOf('A4')).toBeCloseTo(440);
        expect(() => midiOf('H2')).toThrow();
    });

    it('keeps D♭ E♭ F A♭ B♭ only', () => {
        expect(['Db4', 'Eb4', 'F4', 'Ab4', 'Bb4'].every(n => inKey(midiOf(n)))).toBe(true);
        expect(['C4', 'D4', 'E4', 'Gb4', 'G4', 'A4', 'B4'].some(n => inKey(midiOf(n)))).toBe(false);
    });

    it('retunes a measured pitch to a key note', () => {
        expect(retuneRate(93, 'Ab6')).toBeCloseTo(Math.pow(2, -1 / 12));
        expect(retuneRate(80, 'Ab5')).toBe(1);
    });

    it('seeded noise repeats', () => {
        const a = seededRandom(5);
        const b = seededRandom(5);
        const xs = Array.from({ length: 5 }, () => a());
        expect(xs).toEqual(Array.from({ length: 5 }, () => b()));
        expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
    });
});

describe('Gestures', () => {
    it('cover every SFX key', () => {
        expect(Object.keys(GESTURES).sort()).toEqual([...NAMES].sort());
    });

    it('stay in key, except notes marked as a clash in a harm sound', () => {
        for (const [name, g] of Object.entries(GESTURES)) {
            for (const n of g.notes) {
                if (n.clash) expect(g.mood, `${name} ${n.note}`).toBe('harm');
                else expect(inKey(midiOf(n.note)), `${name} ${n.note}`).toBe(true);
            }
        }
    });

    it('fit their render length', () => {
        for (const [name, g] of Object.entries(GESTURES)) {
            const end = Math.max(...g.notes.map(n => n.at + (n.attack ?? 0) + n.dur), ...(g.noise ?? []).map(n => n.at + n.dur));
            expect(end, name).toBeLessThanOrEqual(g.length);
        }
    });

    it('the Sentry root keeps the pickup climb in key', () => {
        const root = midiOf(GESTURES.sentry.notes[0].note);
        // Major pentatonic degrees above the root: 0 2 4 7 9
        expect([0, 2, 4, 7, 9].every(s => inKey(root + s))).toBe(true);
    });
});

describe('Variants', () => {
    it('every sound gets the three families; pitched shipped files get a retuned copy', () => {
        for (const name of NAMES) {
            const ids = variantsFor(name).map(v => v.id);
            expect(ids.slice(-3)).toEqual(['sonar', 'crystal', 'analog']);
        }
        expect(variantsFor('sentry').map(v => v.id)).toEqual(['current', 'retuned', 'sonar', 'crystal', 'analog']);
        expect(variantsFor('bump').map(v => v.id)).toEqual(['current', 'sonar', 'crystal', 'analog']);
        expect(variantsFor('lightOut').map(v => v.id)).toEqual(['sonar', 'crystal', 'analog']);
        expect(variantsFor('sentry')[1].detail).toBe('the same file moved -1.00 semitones to Ab6');
    });
});

describe('Picks', () => {
    it('parse defensively', () => {
        expect(parsePicks(null, NAMES)).toEqual({ pick: {}, note: {} });
        expect(parsePicks('{bad', NAMES)).toEqual({ pick: {}, note: {} });
        const raw = JSON.stringify({ pick: { lidar: 'sonar', bump: 'nope', ghost: 'sonar' }, note: { lidar: 'love it', bump: 3 } });
        expect(parsePicks(raw, NAMES)).toEqual({ pick: { lidar: 'sonar' }, note: { lidar: 'love it' } });
    });

    it('format one line per sound', () => {
        const text = formatPicks({ pick: { lidar: 'crystal' }, note: { lidar: ' brighter ' } }, ['lidar', 'bump'], id => id.toUpperCase());
        expect(text).toBe('Echoes sound picks (#211)\nlidar: CRYSTAL (brighter)\nbump: (no pick)');
    });
});

describe('encodeWav', () => {
    it('writes a 16-bit PCM header and clipped, interleaved samples', () => {
        const buf = encodeWav([new Float32Array([0, 1, -2]), new Float32Array([0.5, -1, 0])], 48000);
        const v = new DataView(buf);
        expect(buf.byteLength).toBe(44 + 3 * 2 * 2);
        expect(String.fromCharCode(...new Uint8Array(buf, 0, 4))).toBe('RIFF');
        expect(v.getUint16(22, true)).toBe(2);
        expect(v.getUint32(24, true)).toBe(48000);
        expect(v.getInt16(46, true)).toBe(Math.round(0.5 * 0x7fff));
        expect(v.getInt16(48, true)).toBe(0x7fff);
        expect(v.getInt16(52, true)).toBe(-0x8000);
    });
});
