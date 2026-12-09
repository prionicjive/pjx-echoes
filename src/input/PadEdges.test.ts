import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { PadButtonEdges, StickSnapBackFilter, padJustPressed, type SnapBackOptions } from './PadEdges';

const FIRE = 0;
const START = 9;
/** Buttons 0..9 with the given ones held. */
const held = (...down: number[]) => Array.from({ length: 10 }, (_, i) => down.includes(i));

describe('padJustPressed', () => {
    it('is down now and was not down before', () => {
        expect(padJustPressed([true, true, false], [false, true, true])).toEqual([true, false, false]);
        expect(padJustPressed([true], [])).toEqual([true]);
    });
});

describe('PadButtonEdges (BUG-5: a button held through a reconnect is not a press)', () => {
    it('a press fires once, then holding is not a press', () => {
        const edges = new PadButtonEdges();
        expect(edges.update(held())[FIRE]).toBe(false);
        expect(edges.update(held(FIRE))[FIRE]).toBe(true);
        expect(edges.update(held(FIRE))[FIRE]).toBe(false);
        expect(edges.update(held())[FIRE]).toBe(false);
        expect(edges.update(held(FIRE))[FIRE]).toBe(true);
    });

    it('the first connection counts its press (browsers reveal a pad only after one: Start on the boot screen)', () => {
        const edges = new PadButtonEdges();
        expect(edges.update(null)).toEqual([]);
        expect(edges.update(held(START))[START]).toBe(true);
    });

    it('fire and Start held through a disconnect / reconnect: no stray LIDAR pulse or pause', () => {
        const edges = new PadButtonEdges();
        edges.update(held());
        edges.update(held(FIRE, START));
        expect(edges.update(null)).toEqual([]); // Bluetooth drops
        expect(edges.update(null)).toEqual([]);
        const back = edges.update(held(FIRE, START)); // Comes back with both still held
        expect(back.some(Boolean)).toBe(false);
        expect(edges.update(held(FIRE, START)).some(Boolean)).toBe(false);
        // Released and pressed again: a real press
        edges.update(held());
        const again = edges.update(held(FIRE));
        expect(again[FIRE]).toBe(true);
        expect(again[START]).toBe(false);
    });

    it('after a reconnect, a button pressed on the next poll is a press', () => {
        const edges = new PadButtonEdges();
        edges.update(held());
        edges.update(null);
        expect(edges.update(held()).some(Boolean)).toBe(false);
        expect(edges.update(held(FIRE))[FIRE]).toBe(true);
    });
});

describe('StickSnapBackFilter (RISK-1 / AGENT-7: fed every poll, inside the deadzone too)', () => {
    const cfg: SnapBackOptions = Config.Movement.Gamepad.SnapBack;
    const dz = Config.Movement.Gamepad.stickDeadzone;
    const FRAME = 1000 / 60;

    /** Feeds `(x, y)` readings one frame apart from t = 0 and returns which were suppressed. */
    function run(readings: [number, number][], options: SnapBackOptions = cfg): boolean[] {
        const filter = new StickSnapBackFilter(options, -FRAME);
        return readings.map(([x, y], i) => filter.suppress(x, y, dz, i * FRAME));
    }

    it('the config is what these sequences assume', () => {
        expect(cfg.enabled).toBe(true);
        expect(dz).toBeLessThan(0.2);
        expect(cfg.maxMagnitude).toBeGreaterThan(0.5);
        expect(cfg.windowMs).toBeGreaterThan(3 * FRAME);
        expect(cfg.windowMs).toBeLessThan(7 * FRAME);
    });

    it('a release through the deadzone: the spring-back overshoot is suppressed', () => {
        const out = run([[1, 0], [1, 0], [0.05, 0], [-0.4, 0], [-0.2, 0], [0, 0]]);
        expect(out).toEqual([false, false, false, true, true, false]);
    });

    it('a strong opposite push during the window is an intentional throw', () => {
        const out = run([[1, 0], [0, 0], [-0.9, 0], [-0.4, 0]]);
        expect(out).toEqual([false, false, false, false]); // The throw closes the window and sets the new direction
    });

    it('the window runs from the release in the deadzone, not from the next reading outside it', () => {
        // Right, released straight into the deadzone (window opens at frame 1), rest, then a gentle left push.
        // Fed only outside the deadzone, the filter saw the drop late (frame 5, 0.9 -> 0.2 over 5 frames still
        // reads as a release) and suppressed the deliberate push until frame 11.
        const readings: [number, number][] = [[0.9, 0], [0, 0], [0, 0], [0, 0], [0, 0], [-0.2, 0]];
        for (let i = 0; i < 6; i++) readings.push([-0.4, 0]);
        const out = run(readings);
        const closesAt = Math.ceil((FRAME + cfg.windowMs) / FRAME); // First frame past the window opened at frame 1
        out.forEach((suppressed, i) => expect(suppressed, `frame ${i}`).toBe(i >= 5 && i < closesAt));
    });

    it('a stick resting in the deadzone forgets its old direction (a later slow push is never suppressed)', () => {
        // Slow release (no window), rest, slow reversal
        const readings: [number, number][] = [[0.5, 0], [0.4, 0], [0.3, 0], [0.2, 0], [0.1, 0], [0, 0]];
        for (const x of [-0.2, -0.3, -0.4, -0.5]) readings.push([x, 0]);
        expect(run(readings).some(Boolean)).toBe(false);
    });

    it('disabled: never suppresses', () => {
        expect(run([[1, 0], [0, 0], [-0.4, 0]], { ...cfg, enabled: false })).toEqual([false, false, false]);
    });

    it('reset() drops the window', () => {
        const filter = new StickSnapBackFilter(cfg, 0);
        filter.suppress(1, 0, dz, FRAME);
        filter.suppress(0, 0, dz, 2 * FRAME); // Window opens
        filter.reset(3 * FRAME);
        expect(filter.suppress(-0.4, 0, dz, 4 * FRAME)).toBe(false);
    });
});
