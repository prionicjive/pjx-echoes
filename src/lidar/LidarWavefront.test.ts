import { describe, expect, it } from 'vitest';
import { LidarConfig } from '../config/LidarConfig';
import { goldenLidarCases, sweepLidarCases } from '../testing/lidarCases';
import { scanLidar, type ScanStretch } from './LidarScan';
import { LidarWavefront } from './LidarWavefront';

const TIMING = { expansionSpeed: 10, maxRadius: 25, fadeOutDuration: 0 };
const items = (...triggers: number[]) => triggers.map(triggerRadius => ({ triggerRadius }));

/** Runs the wavefront at `dt` until dead, draining after every update like LidarManager. */
function runToEnd<T extends { triggerRadius: number }>(wave: LidarWavefront<T>, dt: number) {
    const drained: T[] = [];
    const radiusAtDrain: number[] = [];
    for (let frame = 0; !wave.isDead() && frame < 10_000; frame++) {
        wave.update(dt);
        const before = drained.length;
        wave.drain(drained);
        for (let k = before; k < drained.length; k++) radiusAtDrain.push(wave.radius);
    }
    return { drained, radiusAtDrain };
}

describe('LidarWavefront', () => {
    it('hands out items in order, never before the wave reaches them', () => {
        const wave = new LidarWavefront(items(1, 2, 2, 7.5, 24), TIMING);
        const { drained, radiusAtDrain } = runToEnd(wave, 1 / 60);
        expect(drained.map(d => d.triggerRadius)).toEqual([1, 2, 2, 7.5, 24]);
        drained.forEach((d, k) => expect(radiusAtDrain[k]).toBeGreaterThanOrEqual(d.triggerRadius));
    });

    it('hands out everything once the wave reaches maxRadius, even a trigger an ulp beyond it', () => {
        const ulpAbove = 25.000000000000004;
        expect(ulpAbove).toBeGreaterThan(25);
        const wave = new LidarWavefront(items(3, 25, ulpAbove), TIMING);
        const out: { triggerRadius: number }[] = [];
        wave.update(2.4); // radius 24: nothing at 25 yet
        wave.drain(out);
        expect(out.map(d => d.triggerRadius)).toEqual([3]);
        wave.update(1); // reaches 25: expansion ends, every remaining item is due
        wave.drain(out);
        expect(out.map(d => d.triggerRadius)).toEqual([3, 25, ulpAbove]);
        expect(wave.isDead()).toBe(true); // fadeOutDuration 0
    });

    it('fades over fadeOutDuration after expanding, then dies', () => {
        const wave = new LidarWavefront(items(), { ...TIMING, fadeOutDuration: 1 });
        wave.update(2.4);
        expect(wave.phase).toBe('expanding');
        wave.update(0.1); // reaches 25; as before #64, that frame's dt also counts toward the fade
        expect(wave.phase).toBe('fading');
        expect(wave.fadeAlpha).toBeCloseTo(0.9, 12);
        wave.update(0.4);
        expect(wave.fadeAlpha).toBeCloseTo(0.5, 12);
        wave.update(0.6);
        expect(wave.isDead()).toBe(true);
        expect(wave.fadeAlpha).toBe(0);
        wave.update(1);
        expect(wave.radius).toBe(25);
    });

    it('drains every stretch of every real pulse by the end of the expansion (60 and 144 Hz)', () => {
        for (const { label, origin, surface } of [...goldenLidarCases(), ...sweepLidarCases()]) {
            const { stretches } = scanLidar(origin.x, origin.y, surface);
            for (const dt of [1 / 60, 1 / 144]) {
                const { drained } = runToEnd(new LidarWavefront<ScanStretch>(stretches, LidarConfig), dt);
                expect(drained.length, `${label} @ ${dt}`).toBe(stretches.length);
            }
        }
    });
});
