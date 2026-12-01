// Golden pin of the LIDAR scan output (glow count, hit rays, trigger radii, endpoints, colors, normals) on
// 3 caves x 3 origins. Hashes are over the raw Float64 bits, so a 1-ulp or ordering change fails.
// Pinned from the original LidarPulse scan (src/testing/lidarReference.ts) before LidarScan replaced it.
// If the scan changes on purpose, review the diff and run `npx vitest run -u`.
import { describe, expect, it } from 'vitest';
import { goldenLidarCases, summarizeGlows } from '../testing/lidarCases';
import { scanLidar } from './LidarScan';

describe('LIDAR scan golden pin (3 caves x 3 origins)', () => {
    it('matches the pinned glow output', () => {
        const out: Record<string, ReturnType<typeof summarizeGlows>> = {};
        for (const { label, origin, collision } of goldenLidarCases()) {
            const { hitEdge, glows } = scanLidar(origin.x, origin.y, collision);
            out[label] = summarizeGlows(glows, hitEdge.filter(e => e >= 0).length);
        }
        expect(out).toMatchInlineSnapshot(`
          {
            "bench-depth-6@6 sentry0": {
              "colorNormalHash": "85bc4d65",
              "endpointHash": "4cb460c1",
              "glows": 259,
              "hitRays": 292,
              "triggerHash": "1541b262",
              "triggerMax": 24.384912486609597,
              "triggerMin": 2.5003808201097693,
            },
            "bench-depth-6@6 sentryN": {
              "colorNormalHash": "a82c2c8f",
              "endpointHash": "e739eac9",
              "glows": 270,
              "hitRays": 297,
              "triggerHash": "088c803d",
              "triggerMax": 24.683990723741786,
              "triggerMin": 5.500837804241493,
            },
            "bench-depth-6@6 spawn": {
              "colorNormalHash": "ad33e064",
              "endpointHash": "fbc712f3",
              "glows": 290,
              "hitRays": 320,
              "triggerHash": "6ff3eeed",
              "triggerMax": 23.964384989315104,
              "triggerMin": 0.8759665374623853,
            },
            "lidar-golden-1@1 sentry0": {
              "colorNormalHash": "6479fdff",
              "endpointHash": "843a7551",
              "glows": 292,
              "hitRays": 340,
              "triggerHash": "dc26d776",
              "triggerMax": 24.85408600788676,
              "triggerMin": 2.5003808201097693,
            },
            "lidar-golden-1@1 sentryN": {
              "colorNormalHash": "58bebf80",
              "endpointHash": "a51c7cf4",
              "glows": 312,
              "hitRays": 360,
              "triggerHash": "5d0d2b8a",
              "triggerMax": 21.75408965460334,
              "triggerMin": 2.5003808201097693,
            },
            "lidar-golden-1@1 spawn": {
              "colorNormalHash": "7b30a6f4",
              "endpointHash": "f29935aa",
              "glows": 332,
              "hitRays": 353,
              "triggerHash": "c1f36247",
              "triggerMax": 22.353708248111744,
              "triggerMin": 0.5000761640219539,
            },
            "lidar-golden-3@3 sentry0": {
              "colorNormalHash": "8ce62217",
              "endpointHash": "7921a89d",
              "glows": 278,
              "hitRays": 318,
              "triggerHash": "1d0be566",
              "triggerMax": 24.845116623101234,
              "triggerMin": 1.7073624812975057,
            },
            "lidar-golden-3@3 sentryN": {
              "colorNormalHash": "1d98228b",
              "endpointHash": "16de5c13",
              "glows": 294,
              "hitRays": 337,
              "triggerHash": "1b0cfcf0",
              "triggerMax": 24.809663422859316,
              "triggerMin": 5.578872997731346,
            },
            "lidar-golden-3@3 spawn": {
              "colorNormalHash": "7ae1ecf1",
              "endpointHash": "f1fde9a6",
              "glows": 310,
              "hitRays": 344,
              "triggerHash": "81e9aade",
              "triggerMax": 23.351884896308974,
              "triggerMin": 2.645884553497454,
            },
          }
        `);
    });
});
