import { describe, expect, it } from 'vitest';
import { resolveProcGenForDepth } from './DepthScaling';
import { DepthScalingConfig, ProcGenLevelsConfig } from '../config/ProcGenLevelsConfig';

describe('resolveProcGenForDepth', () => {
    it('is pure: same depth, same result', () => {
        expect(resolveProcGenForDepth(4)).toEqual(resolveProcGenForDepth(4));
    });

    it('hits keyframes exactly', () => {
        for (const k of DepthScalingConfig.ramp) {
            const s = resolveProcGenForDepth(k.depth).summary;
            expect(s.width).toBe(k.size);
            expect(s.percentOpen).toBe(k.percentOpen);
            expect(s.numExits).toBe(k.numExits);
            expect(s.torches).toBe(k.torches);
            expect(s.antis).toBe(k.antis);
        }
    });

    it('interpolates between keyframes (depth 2 is halfway between depth 1 and 3)', () => {
        const [a, b] = DepthScalingConfig.ramp;
        const s = resolveProcGenForDepth(2).summary;
        expect(s.width).toBe(Math.round((a.size + b.size) / 2 / 2) * 2);
        expect(s.width % 2).toBe(0);
        expect(s.percentOpen).toBeCloseTo((a.percentOpen + b.percentOpen) / 2, 3);
        expect(s.sentries).toBe(Math.round((a.sentries + b.sentries) / 2));
    });

    it('grows monotonically in size up to full size', () => {
        let prev = 0;
        for (let d = 1; d <= DepthScalingConfig.fullSizeDepth; d++) {
            const w = resolveProcGenForDepth(d).summary.width;
            expect(w).toBeGreaterThanOrEqual(prev);
            prev = w;
        }
        expect(prev).toBe(ProcGenLevelsConfig.Standard.Dimensions.width);
    });

    it('clamps: full size from fullSizeDepth onward, depth <= 0 / NaN behaves as depth 1', () => {
        const full = resolveProcGenForDepth(DepthScalingConfig.fullSizeDepth);
        expect(resolveProcGenForDepth(DepthScalingConfig.fullSizeDepth + 50).summary)
            .toEqual({ ...full.summary, depth: DepthScalingConfig.fullSizeDepth + 50 });
        expect(resolveProcGenForDepth(10_000).options).toEqual(full.options);
        const one = resolveProcGenForDepth(1).summary;
        expect(resolveProcGenForDepth(0).summary).toEqual(one);
        expect(resolveProcGenForDepth(-3).summary).toEqual(one);
        expect(resolveProcGenForDepth(NaN).summary).toEqual(one);
    });

    it('Stalkers: none at Depth 1, one from Depth 2, two from Depth 5 (no lights, so the light total ignores them)', () => {
        const counts = Array.from({ length: 10 }, (_, i) => resolveProcGenForDepth(i + 1));
        expect(counts.map(r => r.summary.stalkers)).toEqual([0, 1, 1, 1, 2, 2, 2, 2, 2, 2]);
        expect(counts.map(r => r.options.stalkerCount)).toEqual(counts.map(r => r.summary.stalkers));
        for (const { summary } of counts) {
            expect(summary.totalLights).toBe(1 + 2 * summary.numExits + summary.torches + summary.antis + summary.sentries);
        }
        // Spawn distance keeps Standard's ratio to the cave size
        expect(counts.map(r => r.options.minDistanceBetweenPlayerSpawnAndStalker)).toEqual([12, 14, 16, 19, 22, 24, 24, 24, 24, 24]);
    });

    it('never exceeds maxTotalLights and sentryTarget never exceeds sentries', () => {
        for (let d = 1; d <= 50; d++) {
            const { summary } = resolveProcGenForDepth(d);
            expect(summary.totalLights).toBeLessThanOrEqual(DepthScalingConfig.maxTotalLights);
            expect(summary.sentryTarget).toBeLessThanOrEqual(summary.sentries);
        }
    });

    it('scales spawn/exit distances with cave size', () => {
        const small = resolveProcGenForDepth(1).options;
        const big = resolveProcGenForDepth(6).options;
        expect(small.minDistanceBetweenPlayerSpawnAndExit).toBeLessThan(big.minDistanceBetweenPlayerSpawnAndExit);
        expect(big.minDistanceBetweenPlayerSpawnAndExit).toBe(ProcGenLevelsConfig.Standard.minDistanceBetweenPlayerSpawnAndExit);
    });
});

describe('Depth 1 guardrail', () => {
    it('Depth 1 cave parameters are unchanged', () => {
        const { summary, options } = resolveProcGenForDepth(1);
        const message =
            'Depth 1 tuning changed. The OG screenshot uses a hand-picked seed for the Depth 1 cave: re-verify ' +
            "OG_SEED ('echoes-5') in scripts/generate-og.mjs (sweep --seed with --out), then update this expectation.";
        expect({
            summary,
            gen: options.MapGeneration,
            minSpawnExit: options.minDistanceBetweenPlayerSpawnAndExit,
            minSwitchExit: options.minDistanceBetweenSwitchAndExit,
            minExits: options.minDistanceBetweenExits,
        }, message).toEqual({
            summary: {
                depth: 1, width: 48, height: 48, percentOpen: 0.6, numExits: 1, torches: 3, antis: 1,
                sentries: 7, sentryTarget: 3, stalkers: 0, totalLights: 1 + 2 + 3 + 1 + 7,
            },
            gen: {
                type: 'DrunkardsWalkWithSmoothing',
                Options: { percentOpen: 0.6, maxWalkers: 8, walkerLifetime: 70, smoothingSteps: 2 },
            },
            minSpawnExit: 24,
            minSwitchExit: 16,
            minExits: 18,
        });
    });
});
