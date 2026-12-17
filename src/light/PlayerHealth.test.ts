import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { PlayerHealth } from './PlayerHealth';

const start = () => new PlayerHealth(EntitiesConfig.Player.light!.baseRadius, Config.Player);

describe('PlayerHealth (the same numbers as the light-as-health rules)', () => {
    it('starts at the player light radius, with no stings, not out', () => {
        const h = start();
        expect(h.radius).toBe(7);
        expect(h.stingsTaken).toBe(0);
        expect(h.isOut()).toBe(false);
    });

    it('dimTo lowers a fresh light (a practice room start), never raises it or puts it out', () => {
        const h = start();
        expect(h.dimTo(9)).toBe(false);
        expect(h.dimTo(Config.Player.lightOutRadius)).toBe(false);
        expect(h.radius).toBe(7);
        expect(h.dimTo(2.8)).toBe(true);
        expect(h.radius).toBe(2.8);
        expect(h.heal()).toBe(true);
        expect(h.radius).toBeCloseTo(4.8, 9);
    });

    it('stings cost 2 m down to the 1.5 m floor, and the third puts the light out', () => {
        const h = start();
        h.sting();
        expect(h.radius).toBe(5);
        h.sting();
        expect(h.radius).toBe(3);
        expect(h.isOut()).toBe(false);
        h.sting();
        expect(h.radius).toBe(0);
        expect(h.stingsTaken).toBe(3);
        expect(h.isOut()).toBe(true);
    });

    it('torches heal 2 m up to 20 m, but never relight a light that is out', () => {
        const h = start();
        expect(h.heal()).toBe(true);
        expect(h.radius).toBe(9);
        for (let i = 0; i < 10; i++) h.heal();
        expect(h.radius).toBe(20);
        h.snuff();
        expect(h.heal()).toBe(false);
        expect(h.radius).toBe(0);
    });

    it('the fade lowers it, never below 0, and reports whether it changed', () => {
        const h = start();
        expect(h.fade(0.5)).toBe(true);
        expect(h.radius).toBe(6.5);
        expect(h.fade(0)).toBe(false);
        expect(h.fade(100)).toBe(true);
        expect(h.radius).toBe(0);
        expect(h.fade(1)).toBe(false);
        expect(h.isOut()).toBe(true);
    });

    it('is out at the out radius (1 m)', () => {
        const h = new PlayerHealth(1.05, Config.Player);
        expect(h.isOut()).toBe(false);
        h.fade(0.05);
        expect(h.isOut()).toBe(true);
    });
});
