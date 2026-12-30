import { describe, expect, it } from 'vitest';
import { MotesConfig } from '../config/MotesConfig';
import { MoteWake } from './MoteWake';

const DT = 1 / 60;
/** The orb flies right from x = 0. */
const fly = (seconds: number, speed = 7) => {
    const wake = new MoteWake();
    let x = 0;
    for (let t = 0; t < seconds; t += DT) wake.update(DT, x += speed * DT, 0);
    return { wake, x };
};
const at = (wake: MoteWake, x: number, y: number) => {
    const out = { x: 0, y: 0 };
    wake.velocityAt(x, y, out);
    return out;
};

describe('MoteWake', () => {
    it('is still until the orb moves', () => {
        const wake = new MoteWake();
        for (let i = 0; i < 30; i++) wake.update(DT, 5, 5);
        expect(wake.active).toBe(false);
        expect(at(wake, 6, 5)).toEqual({ x: 0, y: 0 });
    });

    it('pushes the air ahead, and back along the sides', () => {
        const { wake, x } = fly(0.25);
        expect(at(wake, x + 1, 0).x).toBeGreaterThan(1);
        expect(at(wake, x, MotesConfig.wake.pushSize * 1.7).x).toBeLessThan(0);
    });

    it('leaves swirls that turn both ways and die down', () => {
        const { wake, x } = fly(1);
        const behind = Array.from({ length: 12 }, (_, i) => at(wake, x - 1 - i * 0.5, 0).y);
        expect(Math.max(...behind)).toBeGreaterThan(0.3);
        expect(Math.min(...behind)).toBeLessThan(-0.3);
        for (let t = 0; t < MotesConfig.wake.swirlLife + 1; t += DT) wake.update(DT, x, 0);
        expect(wake.active).toBe(false);
    });

    it('stirs more the faster the orb flies', () => {
        const ahead = (speed: number) => { const { wake, x } = fly(0.5, speed); return at(wake, x + 1, 0).x; };
        expect(ahead(7)).toBeGreaterThan(ahead(2) * 2);
    });

    it('has no sources or sinks, so motes never clump', () => {
        const { wake, x } = fly(1);
        const e = 1e-4;
        for (let px = x - 5; px < x + 3; px += 0.7) {
            for (let py = -3; py < 3; py += 0.7) {
                const spread = (at(wake, px + e, py).x - at(wake, px - e, py).x + at(wake, px, py + e).y - at(wake, px, py - e).y) / (2 * e);
                expect(Math.abs(spread)).toBeLessThan(0.05);
            }
        }
    });
});
