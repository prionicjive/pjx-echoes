import { describe, expect, it } from 'vitest';
import { StalkerConfig } from '../config/StalkerConfig';
import {
    afterimageAt, awayAngleDegrees, collapseAt, cutHash, flashAt, hitGlitch, hitPunch, sliceShift, woundGlitch, type GlitchFrame, scorchAt, stutterGlow, stutterOn, woundGlow, type FxFrame,
} from './StalkerFx';

const hit = StalkerConfig.hitFx;
const death = StalkerConfig.deathFx;
const frame = (): FxFrame => ({ alpha: -1, scale: -1 });

describe('StalkerFx hit curves (#184)', () => {
    it('the punch kicks to its scale and eases back to exactly 1', () => {
        expect(hitPunch(0, hit.punch)).toBeCloseTo(hit.punch.scale);
        expect(hitPunch(hit.punch.seconds / 2, hit.punch)).toBeGreaterThan(1);
        expect(hitPunch(hit.punch.seconds / 2, hit.punch)).toBeLessThan(hit.punch.scale);
        expect(hitPunch(hit.punch.seconds, hit.punch)).toBe(1);
        expect(hitPunch(Infinity, hit.punch)).toBe(1);
        expect(hitPunch(NaN, hit.punch)).toBe(1);
    });

    it('the glitch lands on a distortion, settles out, and ends clean', () => {
        const g = hit.glitch;
        const f: GlitchFrame = { dx: 0, dy: 0, sx: 1, sy: 1, split: 0, cut: 0, strength: 0 };
        expect(hitGlitch(0, 11, g, f)).toBe(true);
        expect(f.split).toBeGreaterThan(0);
        expect(Math.abs(f.dx)).toBeLessThanOrEqual(g.offset);
        let clean = 0, strongEarly = 0, strongLate = 0;
        for (let i = 1; i < 200; i++) {
            const age = (i / 200) * g.seconds;
            hitGlitch(age, 11, g, f);
            if (f.split === 0) clean++;
            if (age < g.seconds / 3) strongEarly = Math.max(strongEarly, f.split);
            if (age > (2 * g.seconds) / 3) strongLate = Math.max(strongLate, f.split);
        }
        expect(clean).toBeGreaterThan(0);
        expect(strongLate).toBeLessThan(strongEarly);
        expect(hitGlitch(g.seconds, 11, g, f)).toBe(false);
        expect(f).toMatchObject({ dx: 0, dy: 0, sx: 1, sy: 1, split: 0, strength: 0 });
        expect(sliceShift(f, 0, 11, g)).toBe(0);
    });

    it('a glitch frame tears some slices sideways, each its own way, within the shift', () => {
        const g = hit.glitch;
        const f: GlitchFrame = { dx: 0, dy: 0, sx: 1, sy: 1, split: 0, cut: 0, strength: 0 };
        hitGlitch(0, 3, g, f);
        const shifts = Array.from({ length: 40 }, (_, i) => sliceShift(f, i, 3, g));
        expect(shifts.some(v => v === 0)).toBe(true);
        expect(shifts.some(v => v > 0)).toBe(true);
        expect(shifts.some(v => v < 0)).toBe(true);
        for (const v of shifts) expect(Math.abs(v)).toBeLessThanOrEqual(g.sliceShift);
    });

    it('a wounded Stalker tics now and then (more per wound); an unhurt one never does', () => {
        const g = hit.glitch;
        const f: GlitchFrame = { dx: 0, dy: 0, sx: 1, sy: 1, split: 0, cut: 0, strength: 0 };
        const tics = (wounds: number) => {
            let n = 0;
            for (let i = 0; i < 3000; i++) if (woundGlitch(i / g.tic.hz, wounds, 5, g, f)) n++;
            return n;
        };
        expect(tics(0)).toBe(0);
        expect(tics(1)).toBeGreaterThan(0);
        expect(tics(2)).toBeGreaterThan(tics(1));
    });

    it('the stun stutter opens on a white cut and then mixes on and off cuts', () => {
        expect(stutterOn(0, hit.stutter)).toBe(true);
        const cuts = Array.from({ length: 40 }, (_, i) => stutterOn((i + 0.5) / hit.stutter.hz, hit.stutter));
        expect(cuts.some(c => !c)).toBe(true);
        expect(cuts.filter(c => c).length).toBeGreaterThan(cuts.length / 3);
        expect(stutterGlow(0, hit.stutter)).toBe(1);
        const off = cuts.indexOf(false);
        expect(stutterGlow((off + 0.5) / hit.stutter.hz, hit.stutter)).toBeCloseTo(1 - hit.stutter.depth);
    });

    it('an unhurt halo is untouched; each wound dims it more and drops it out more often', () => {
        for (let t = 0; t < 5; t += 0.05) expect(woundGlow(t, 0, hit.wound)).toBe(1);
        const sample = (wounds: number) => {
            let sum = 0, drops = 0;
            for (let i = 0; i < 2000; i++) {
                const g = woundGlow(i / hit.wound.dropHz, wounds, hit.wound);
                sum += g;
                if (g < 1 - hit.wound.dim * wounds - 1e-9) drops++;
            }
            return { mean: sum / 2000, drops };
        };
        const one = sample(1), two = sample(2);
        expect(two.mean).toBeLessThan(one.mean);
        expect(one.mean).toBeLessThan(1);
        expect(two.drops).toBeGreaterThan(one.drops);
        expect(one.drops).toBeGreaterThan(0);
    });

    it('is deterministic (the same time gives the same glow)', () => {
        expect(woundGlow(1.234, 2, hit.wound)).toBe(woundGlow(1.234, 2, hit.wound));
        expect(cutHash(7)).toBe(cutHash(7));
        expect(cutHash(7)).toBeGreaterThanOrEqual(0);
        expect(cutHash(7)).toBeLessThan(1);
    });

    it('the afterimage swells while it fades and ends on time', () => {
        const f = frame();
        expect(afterimageAt(0, hit.afterimage, f)).toBe(true);
        expect(f.alpha).toBeCloseTo(hit.afterimage.alpha);
        expect(f.scale).toBeCloseTo(1);
        expect(afterimageAt(hit.afterimage.seconds * 0.5, hit.afterimage, f)).toBe(true);
        expect(f.alpha).toBeLessThan(hit.afterimage.alpha);
        expect(f.scale).toBeGreaterThan(1);
        expect(afterimageAt(hit.afterimage.seconds, hit.afterimage, f)).toBe(false);
    });
});

describe('StalkerFx death curves (#184)', () => {
    it('the collapse shrinks to its scale, whitens, and hands over to the burst on time', () => {
        const f = frame();
        expect(collapseAt(0, death, f)).toBe(true);
        expect(f.scale).toBeCloseTo(1);
        expect(f.alpha).toBe(0);
        expect(collapseAt(death.collapseSeconds * 0.999, death, f)).toBe(true);
        expect(f.scale).toBeCloseTo(death.collapseScale, 1);
        expect(f.alpha).toBe(1);
        expect(collapseAt(death.collapseSeconds, death, f)).toBe(false);
    });

    it('the flash grows from nothing as it fades; the scorch holds, then fades out', () => {
        const f = frame();
        expect(flashAt(0, death.flash, f)).toBe(true);
        expect(f.scale).toBe(0);
        expect(f.alpha).toBeCloseTo(death.flash.alpha);
        expect(flashAt(death.flash.seconds, death.flash, f)).toBe(false);

        expect(scorchAt(0, death.scorch, f)).toBe(true);
        expect(f.alpha).toBeCloseTo(death.scorch.alpha);
        expect(scorchAt(death.scorch.seconds * 0.9, death.scorch, f)).toBe(true);
        expect(f.alpha).toBeLessThan(death.scorch.alpha / 2);
        expect(scorchAt(death.scorch.seconds, death.scorch, f)).toBe(false);
    });

    it('beats in order: the collapse is short, the flash outlives it, the scorch lingers', () => {
        expect(death.collapseSeconds).toBeLessThan(0.3); // a beat, not a wait
        expect(death.flash.seconds).toBeGreaterThan(death.collapseSeconds);
        expect(death.scorch.seconds).toBeGreaterThan(death.flash.seconds);
    });
});

describe('awayAngleDegrees (the emitter is y-up: emitAngle 90 throws up the screen)', () => {
    it('points from the pulse origin through the Stalker', () => {
        expect(awayAngleDegrees(0, 0, 1, 0)).toBeCloseTo(0);
        expect(awayAngleDegrees(0, 0, 0, -1)).toBeCloseTo(90); // up the screen (y down)
        expect(awayAngleDegrees(0, 0, -1, 0)).toBeCloseTo(-180);
        expect(awayAngleDegrees(2, 2, 2, 2)).toBe(0);
    });
});
