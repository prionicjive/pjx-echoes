import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config.ts';
import { pentatonicSemitones, sentryPickupRate } from './PickupPitch.ts';

const pitch = { topDegree: 3, lowestDegree: -5 };
const semis = (rate: number) => Math.round(12 * Math.log2(rate) * 1000) / 1000;

describe('pentatonicSemitones', () => {
    it('walks the major pentatonic up and down', () => {
        expect([-5, -4, -1, 0, 1, 2, 3, 4, 5, 6].map(pentatonicSemitones)).toEqual([-12, -10, -3, 0, 2, 4, 7, 9, 12, 14]);
    });
});

describe('sentryPickupRate', () => {
    it('climbs to the top degree on the last pickup', () => {
        expect([1, 2, 3, 4].map(n => semis(sentryPickupRate(n, 4, pitch)))).toEqual([0, 2, 4, 7]);
    });

    it('starts lower in a cave with more Sentries, and never below the lowest degree', () => {
        expect([1, 2, 9].map(n => semis(sentryPickupRate(n, 9, pitch)))).toEqual([-12, -10, 7]);
        expect(semis(sentryPickupRate(1, 20, pitch))).toBe(-12);
        expect(semis(sentryPickupRate(20, 20, pitch))).toBe(7);
    });

    it('rises strictly with every pickup until the climb is clamped', () => {
        for (let target = 1; target <= 9; target++) {
            for (let n = 2; n <= target; n++) {
                expect(sentryPickupRate(n, target, pitch)).toBeGreaterThan(sentryPickupRate(n - 1, target, pitch));
            }
        }
    });

    it('plays as recorded without a target or past it', () => {
        expect(sentryPickupRate(1, 0, pitch)).toBe(1);
        expect(sentryPickupRate(5, 4, pitch)).toBe(1);
    });

    it('uses the configured ladder', () => {
        expect(semis(sentryPickupRate(4, 4, Config.Audio.sentryPitch))).toBe(7);
    });
});
