import { describe, expect, it } from 'vitest';
import { MotesConfig } from '../config/MotesConfig';
import { SpatialGrid } from '../utils/SpatialGrid';
import { MoteWake } from './MoteWake';
import { MAX_GLOWS, MoteWaves, type MoteWaveKind } from './MoteWaves';

const DT = 1 / 60;
const { waves: WAVES } = MotesConfig;

/** Rings of motes around the origin, and an orb resting there that collects within `reach`. */
function ring(radii: number[], perRing = 40): number[] {
    return radii.flatMap(r => Array.from({ length: perRing }, (_, i) => {
        const a = (i / perRing) * 2 * Math.PI;
        return [r * Math.cos(a), r * Math.sin(a)];
    }).flat());
}

function setup(motes: number[], { walls = [] as ConstructorParameters<typeof SpatialGrid>[0], reach = 0 } = {}) {
    const positions = new Float32Array(motes);
    const home = positions.slice();
    const wake = new MoteWake(positions, new SpatialGrid(walls, 4));
    let view = { minX: -99, maxX: 99, minY: -99, maxY: 99 };
    const run = (seconds: number) => {
        let moving = false;
        for (let t = 0; t < seconds; t += DT) moving = wake.update(DT, 0, 0, reach, view);
        return moving;
    };
    const look = (minX: number, maxX: number) => { view = { ...view, minX, maxX }; };
    const shift = (i: number) => Math.hypot(positions[i] - home[i], positions[i + 1] - home[i + 1]);
    const pulse = (kind: MoteWaveKind) => wake.waves.start(kind, 0, 0);
    return { positions, home, run, shift, pulse, look, glow: wake.glow };
}

describe('a sonar wave through the motes', () => {
    it('reaches a mote with its front, not before', () => {
        const { run, shift, pulse } = setup([5, 0]);
        pulse('lidar');
        run(5 / WAVES.lidar.speed - 0.05);
        expect(shift(0)).toBe(0);
        run(0.1);
        expect(shift(0)).toBeGreaterThan(0);
    });

    it('moves nothing past its reach', () => {
        const { run, shift, pulse } = setup([WAVES.stalkerDeath.reach + 0.1, 0]);
        pulse('stalkerDeath');
        run(2);
        expect(shift(0)).toBe(0);
    });

    const mean = (positions: Float32Array) => {
        let sum = 0;
        for (let i = 0; i < positions.length; i += 2) sum += Math.hypot(positions[i], positions[i + 1]);
        return sum / (positions.length / 2);
    };

    it('pushes motes outward, and they stay where they come to rest', () => {
        const { positions, run, pulse } = setup(ring([3]));
        pulse('lidar');
        run(0.9);
        expect(mean(positions)).toBeGreaterThan(4);
        run(1.6);
        const atTheEnd = mean(positions);
        expect(run(6)).toBe(false);
        expect(mean(positions)).toBeGreaterThan(atTheEnd - 0.1);
        const rest = positions.slice();
        run(5);
        expect(positions).toEqual(rest);
    });

    it('keeps pushing until the pulse is over', () => {
        const { positions, run, pulse } = setup(ring([3]));
        pulse('lidar');
        run(1);
        const early = mean(positions);
        run(1);
        expect(mean(positions)).toBeGreaterThan(early + 0.3);
    });

    it('carries motes right behind the front, at its pace, and lets them fly on at its end', () => {
        const { positions, run, pulse } = setup(ring([3, 4, 5], 100));
        const radii = () => Array.from({ length: positions.length / 2 }, (_, m) => Math.hypot(positions[m * 2], positions[m * 2 + 1])).sort((a, b) => a - b);
        const { speed, reach } = WAVES.lidar;
        pulse('lidar');
        for (const front of [10, 14, 18]) {
            run((front === 10 ? 10 : 4) / speed - DT / 2);
            expect(radii()[150]).toBeGreaterThan(front - 2.5);
            expect(radii()[299]).toBeLessThan(front + 1);
        }
        run(0.7);
        const atTheEnd = radii()[150];
        run(1);
        const after = radii()[150];
        expect(after).toBeGreaterThan(atTheEnd + 1);
        expect(run(1)).toBe(true); // still drifting
        expect(run(6)).toBe(false);
        expect(radii()[150]).toBeLessThan(after + 1.5);
        expect(radii()[299]).toBeLessThan(reach + 6);
        expect(radii()[280] - radii()[60]).toBeGreaterThan(3); // no ring of motes
    });

    it('reaches as far as the pulse itself', () => {
        const { positions, run, pulse } = setup(ring([18]));
        pulse('lidar');
        run(2.4);
        expect(mean(positions)).toBeGreaterThan(18.5);
    });

    it('batters motes off a straight line', () => {
        // Swung to and fro across their way out
        const { positions, run, pulse } = setup(ring([3]));
        pulse('lidar');
        let sideways = 0;
        for (let n = 0; n < 140; n++) {
            const before = positions.slice();
            run(DT / 2);
            for (let i = 0; i < positions.length; i += 2) {
                sideways += Math.abs(before[i] * positions[i + 1] - before[i + 1] * positions[i]) / Math.hypot(before[i], before[i + 1]);
            }
        }
        expect(sideways / (positions.length / 2)).toBeGreaterThan(1.5);
    });

    it('lights the motes a pulse hits, and lets them go dark again', () => {
        const { glow, run, pulse } = setup([3, 0, 20, 0], { walls: [{ a: { x: 15, y: -50 }, b: { x: 15, y: 50 } }] });
        pulse('lidar');
        run(0.4);
        expect(glow[0]).toBeGreaterThan(150);
        run(1);
        const fading = glow[0];
        expect(fading).toBeGreaterThan(0);
        expect(fading).toBeLessThan(150);
        run(WAVES.hitGlow.seconds);
        expect([...glow]).toEqual([0, 0, 0, 0]); // the second is behind rock: never lit
    });

    it('puts motes out of sight straight where the pulse would leave them, never through rock', () => {
        const row = Array.from({ length: 40 }, (_, m) => [9, (m - 20) * 0.1]).flat();
        const walls = [{ a: { x: 14, y: -50 }, b: { x: 14, y: 50 } }];
        const { positions, glow, run, pulse, look } = setup(row, { walls });
        look(-5, 6);
        pulse('lidar');
        run(0.8);
        expect(mean(positions)).toBeLessThan(9.2); // not before the front is there
        run(0.2);
        expect(mean(positions)).toBeGreaterThan(11);
        for (let i = 0; i < positions.length; i += 2) expect(positions[i]).toBeLessThan(14);
        const there = positions.slice();
        run(3);
        expect(positions).toEqual(there);
        expect(Math.max(...glow)).toBe(0);
    });

    it('only pulses light motes this way', () => {
        const { glow, run, pulse } = setup([3, 0]);
        pulse('stalkerDeath');
        pulse('ascension');
        run(0.5);
        expect(glow[0]).toBe(0);
    });

    it('bounces them off rock, never through it', () => {
        const rock = 4;
        const motes = Array.from({ length: 12 }, (_, i) => [3, (i - 6) * 0.05]).flat();
        const { positions, run, pulse } = setup(motes, { walls: [{ a: { x: rock, y: -50 }, b: { x: rock, y: 50 } }] });
        pulse('ascension');
        const farthest = motes.map(() => 0);
        let back = 0;
        for (let n = 0; n < 45; n++) {
            run(DT / 2);
            for (let i = 0; i < positions.length; i += 2) farthest[i] = Math.max(farthest[i], positions[i]);
        }
        for (let i = 0; i < positions.length; i += 2) {
            expect(farthest[i]).toBeLessThan(rock);
            if (farthest[i] > rock - 0.35 && positions[i] < farthest[i] - 0.3) back++;
        }
        expect(back).toBeGreaterThan(3);
    });

    it('clears the air as far as the pulse goes, but for a few scattered motes, however many pulses', () => {
        const { positions, run, pulse } = setup(ring([3, 4, 5, 6, 7, 8], 100));
        const left = () => {
            let n = 0;
            for (let i = 0; i < positions.length; i += 2) if (Math.hypot(positions[i], positions[i + 1]) < 12) n++;
            return n / (positions.length / 2);
        };
        for (let n = 0; n < 5; n++) {
            pulse('lidar');
            run(5);
            expect(left()).toBeGreaterThan(0.07);
            expect(left()).toBeLessThan(0.13);
        }
    });

    it('leaves the motes the orb is drawing in to the orb', () => {
        const { run, shift, pulse } = setup([0.9, 0], { reach: 2 });
        pulse('ascension');
        run(1);
        expect(shift(0)).toBe(0);
    });

    it('is stopped by rock', () => {
        const { run, shift, pulse } = setup([5, 0], { walls: [{ a: { x: 4, y: -10 }, b: { x: 4, y: 10 } }] });
        pulse('ascension');
        run(1);
        expect(shift(0)).toBe(0);
    });
});

describe('MoteWaves', () => {
    const glows = (waves: MoteWaves) => {
        const out = new Float32Array(MAX_GLOWS * 3);
        waves.writeGlows(out);
        return out;
    };

    it('keeps a glowing wave until its last motes have faded, and drops the others at their end', () => {
        const waves = new MoteWaves();
        waves.start('lidar', 0, 0);
        waves.start('stalkerDeath', 1, 2);
        const { reach, speed } = WAVES.stalkerDeath;
        const tail = reach / speed + WAVES.glow.seconds;
        for (let t = 0; t < tail - 0.1; t += DT) waves.advance(DT);
        expect(waves.live.some(w => w.glows)).toBe(true);
        for (let t = 0; t < 2; t += DT) waves.advance(DT);
        expect(waves.live).toHaveLength(0);
    });

    it('hands over only glowing waves, newest first, and marks empty slots', () => {
        const waves = new MoteWaves();
        expect([...glows(waves)].filter((_, i) => i % 3 === 2)).toEqual([-1, -1, -1]);
        waves.start('lidar', 9, 9);
        for (let x = 1; x <= MAX_GLOWS + 1; x++) waves.start('stalkerDeath', x, 0);
        expect([...glows(waves)].filter((_, i) => i % 3 === 0)).toEqual([4, 3, 2]);
    });
});
