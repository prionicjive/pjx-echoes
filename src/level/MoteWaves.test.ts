import { describe, expect, it } from 'vitest';
import { MotesConfig } from '../config/MotesConfig';
import { SpatialGrid } from '../utils/SpatialGrid';
import { MoteWake } from './MoteWake';
import { MAX_GLOWS, MoteWaves, type MoteWaveKind, type MoteWaveStyle } from './MoteWaves';

const DT = 1 / 60;
const { waves: WAVES } = MotesConfig;

/** Rings of motes around the origin, and an orb resting there that collects within `reach`. */
function ring(radii: number[], perRing = 40): number[] {
    return radii.flatMap(r => Array.from({ length: perRing }, (_, i) => {
        const a = (i / perRing) * 2 * Math.PI;
        return [r * Math.cos(a), r * Math.sin(a)];
    }).flat());
}

function setup(motes: number[], { walls = [] as ConstructorParameters<typeof SpatialGrid>[0], reach = 0, style = 'push' as MoteWaveStyle } = {}) {
    const positions = new Float32Array(motes);
    const home = positions.slice();
    const wake = new MoteWake(positions, new SpatialGrid(walls, 4));
    const run = (seconds: number) => {
        let moving = false;
        for (let t = 0; t < seconds; t += DT) moving = wake.update(DT, 0, 0, reach);
        return moving;
    };
    const shift = (i: number) => Math.hypot(positions[i] - home[i], positions[i + 1] - home[i + 1]);
    const pulse = (kind: MoteWaveKind, scale = 1) => wake.waves.start(kind, 0, 0, style, scale);
    return { positions, home, run, shift, pulse };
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

    it('pushes motes outward, and they drift back home', () => {
        const { positions, run, pulse } = setup(ring([3]));
        pulse('lidar');
        run(0.9);
        expect(mean(positions)).toBeGreaterThan(4);
        expect(run(10)).toBe(false);
        expect(mean(positions)).toBeLessThan(3.4);
    });

    it('swirls motes on the spot in the swirl style', () => {
        const { positions, run, shift, pulse } = setup(ring([3]), { style: 'swirl' });
        pulse('lidar');
        run(0.9);
        expect(shift(0)).toBeGreaterThan(0.02);
        expect(Math.abs(mean(positions) - 3)).toBeLessThan(0.3);
        expect(run(10)).toBe(false);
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

    it.each(['push', 'swirl'] as const)('%s: does not empty the air around an orb that keeps pulsing', style => {
        const { positions, run, pulse } = setup(ring([3, 3.5, 4, 4.5, 5]), { style });
        for (let n = 0; n < 10; n++) {
            pulse('lidar');
            run(2.5);
        }
        run(6);
        expect(Math.abs(mean(positions) - 4)).toBeLessThan(0.5);
    });

    it('kicks harder with a bigger scale', () => {
        const moved = (scale: number) => {
            const { run, shift, pulse } = setup([4, 0]);
            pulse('lidar', scale);
            run(0.6);
            return shift(0);
        };
        expect(moved(2)).toBeGreaterThan(moved(1));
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
        waves.start('lidar', 0, 0, 'push');
        waves.start('stalkerDeath', 1, 2, 'push');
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
        waves.start('lidar', 9, 9, 'push');
        for (let x = 1; x <= MAX_GLOWS + 1; x++) waves.start('stalkerDeath', x, 0, 'push');
        expect([...glows(waves)].filter((_, i) => i % 3 === 0)).toEqual([4, 3, 2]);
    });
});
