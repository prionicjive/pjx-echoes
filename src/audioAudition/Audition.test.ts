import { describe, expect, it } from 'vitest';
import { sentryPickupRate } from '../audio/PickupPitch';
import { inKey, TONICS, toneMidi, type MusicKey } from '../audio/MusicKey';
import { AudioConfig, type SfxName } from '../config/AudioConfig';
import { GESTURES } from '../audio/SfxGestures';
import { formatPicks, parsePicks } from './Picks';
import { variantsFor } from './Variants';
import { encodeWav } from './Wav';

const NAMES = Object.keys(AudioConfig.sfx) as SfxName[];
const ALL_KEYS: MusicKey[] = TONICS.flatMap(tonic => (['major', 'minor'] as const).map(mode => ({ tonic, mode })));
const B_MINOR: MusicKey = { tonic: 'B', mode: 'minor' };

describe('Gestures', () => {
    it('cover every SFX key', () => {
        expect(Object.keys(GESTURES).sort()).toEqual([...NAMES].sort());
    });

    it('stay in key in all 24 keys, except shifted notes marked as a clash in a harm sound', () => {
        for (const key of ALL_KEYS) {
            for (const [name, g] of Object.entries(GESTURES)) {
                for (const n of g.notes) {
                    if (n.clash) {
                        expect(g.mood, `${name} ${n.note}`).toBe('harm');
                        expect(n.shift, `${name} ${n.note}`).toBeTruthy();
                    } else {
                        expect(n.shift, `${name} ${n.note}`).toBeUndefined();
                        expect(inKey(key, toneMidi(key, n.note)), `${key.tonic} ${key.mode} ${name} ${n.note}`).toBe(true);
                    }
                }
            }
        }
    });

    it('fit their render length', () => {
        for (const [name, g] of Object.entries(GESTURES)) {
            const end = Math.max(...g.notes.map(n => n.at + (n.attack ?? 0) + n.dur), ...(g.noise ?? []).map(n => n.at + n.dur));
            expect(end, name).toBeLessThanOrEqual(g.length);
        }
    });

    it('the Sentry pickup climb stays in key in all 24 keys', () => {
        for (const key of ALL_KEYS) {
            const root = toneMidi(key, GESTURES.sentry.notes[0].note);
            for (let n = 1; n <= 9; n++) {
                const semis = 12 * Math.log2(sentryPickupRate(n, 9, AudioConfig.sentryPitch));
                expect(inKey(key, root + semis), `${key.tonic} ${key.mode} pickup ${n}`).toBe(true);
            }
        }
    });
});

describe('AudioConfig.voices', () => {
    it('gives every sound a voice: its file or a synth family', () => {
        expect(Object.keys(AudioConfig.voices).sort()).toEqual([...NAMES].sort());
        for (const v of Object.values(AudioConfig.voices)) expect(['file', 'sonar', 'crystal', 'analog']).toContain(v);
    });

    it("owner's picks (2026-12-12): Sonar for every sound", () => {
        expect(new Set(Object.values(AudioConfig.voices))).toEqual(new Set(['sonar']));
    });
});

describe('Variants', () => {
    it('every sound gets the three families; pitched shipped files get a retuned copy', () => {
        for (const name of NAMES) {
            const ids = variantsFor(name, B_MINOR).map(v => v.id);
            expect(ids.slice(-3)).toEqual(['sonar', 'crystal', 'analog']);
        }
        expect(variantsFor('sentry', B_MINOR).map(v => v.id)).toEqual(['current', 'retuned', 'sonar', 'crystal', 'analog']);
        expect(variantsFor('bump', B_MINOR).map(v => v.id)).toEqual(['current', 'sonar', 'crystal', 'analog']);
        expect(variantsFor('lightOut', B_MINOR).map(v => v.id)).toEqual(['sonar', 'crystal', 'analog']);
        expect(variantsFor('sentry', B_MINOR)[1].detail).toBe('the same file moved +5.00 semitones to D7');
        expect(variantsFor('lidar', B_MINOR)[1].detail).toBe('the same file moved -0.52 semitones to F♯5');
    });

    it('retuned files land on a key note', () => {
        for (const key of ALL_KEYS) {
            for (const [name, pitch] of [['lidar', 78.52], ['sentry', 93], ['switch', 76], ['exit', 52]] as const) {
                const rate = variantsFor(name, key)[1].rate!;
                expect(inKey(key, pitch + 12 * Math.log2(rate)), `${key.tonic} ${key.mode} ${name}`).toBe(true);
            }
        }
    });
});

describe('Picks', () => {
    it('parse defensively', () => {
        expect(parsePicks(null, NAMES)).toEqual({ pick: {}, note: {} });
        expect(parsePicks('{bad', NAMES)).toEqual({ pick: {}, note: {} });
        const raw = JSON.stringify({ pick: { lidar: 'sonar', bump: 'nope', ghost: 'sonar' }, note: { lidar: 'love it', bump: 3 } });
        expect(parsePicks(raw, NAMES)).toEqual({ pick: { lidar: 'sonar' }, note: { lidar: 'love it' } });
    });

    it('format one line per sound, with the key', () => {
        const text = formatPicks({ pick: { lidar: 'crystal' }, note: { lidar: ' brighter ' } }, ['lidar', 'bump'], id => id.toUpperCase(), 'B minor');
        expect(text).toBe('Echoes sound picks (#211), key B minor\nlidar: CRYSTAL (brighter)\nbump: (no pick)');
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
