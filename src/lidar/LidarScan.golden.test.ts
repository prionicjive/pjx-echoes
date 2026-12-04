// Golden pin of the LIDAR scan output (stretch count, hit rays, trigger radii, loop arc-length intervals) on
// 3 caves x 3 origins. Floats are rounded to 1 µm before hashing (summarizeStretches refuses a value within 1e-11 m
// of a rounding boundary), so a few-ulp `Math.hypot` difference between Node versions cannot fail it, while any
// real change to the rays or the contour walk does. The hash ignores order within exact trigger ties, which a 1-ulp
// difference reorders (that is what failed #64's first CI run on Node 22).
// If the scan changes on purpose, review the diff and run `npx vitest run -u`.
import { describe, expect, it } from 'vitest';
import { goldenLidarCases, summarizeStretches } from '../testing/lidarCases';
import { scanLidar } from './LidarScan';

describe('LIDAR scan golden pin (3 caves x 3 origins)', () => {
    it('matches the pinned stretch output', () => {
        const out: Record<string, ReturnType<typeof summarizeStretches>> = {};
        for (const { label, origin, surface } of goldenLidarCases()) {
            const { hitEdge, stretches } = scanLidar(origin.x, origin.y, surface);
            out[label] = summarizeStretches(stretches, hitEdge.filter(e => e >= 0).length);
        }
        expect(out).toMatchInlineSnapshot(`
          {
            "bench-depth-6@6 sentry0": {
              "hitRays": 292,
              "stretchHash": "10eb9083",
              "stretches": 340,
              "totalLength": "87.413198",
              "triggerMax": "25.000000",
              "triggerMin": "2.500381",
            },
            "bench-depth-6@6 sentryN": {
              "hitRays": 297,
              "stretchHash": "17175fee",
              "stretches": 334,
              "totalLength": "88.424759",
              "triggerMax": "25.000000",
              "triggerMin": "5.500838",
            },
            "bench-depth-6@6 spawn": {
              "hitRays": 320,
              "stretchHash": "26b3cdeb",
              "stretches": 350,
              "totalLength": "51.359060",
              "triggerMax": "24.272535",
              "triggerMin": "0.875967",
            },
            "lidar-golden-1@1 sentry0": {
              "hitRays": 340,
              "stretchHash": "5dbf25f5",
              "stretches": 363,
              "totalLength": "65.742793",
              "triggerMax": "24.975189",
              "triggerMin": "2.500381",
            },
            "lidar-golden-1@1 sentryN": {
              "hitRays": 360,
              "stretchHash": "69f5c976",
              "stretches": 373,
              "totalLength": "56.714170",
              "triggerMax": "22.040949",
              "triggerMin": "2.500381",
            },
            "lidar-golden-1@1 spawn": {
              "hitRays": 353,
              "stretchHash": "9b37e605",
              "stretches": 370,
              "totalLength": "38.026943",
              "triggerMax": "22.361632",
              "triggerMin": "0.500076",
            },
            "lidar-golden-3@3 sentry0": {
              "hitRays": 318,
              "stretchHash": "c0345b3c",
              "stretches": 339,
              "totalLength": "51.915784",
              "triggerMax": "25.000000",
              "triggerMin": "1.707362",
            },
            "lidar-golden-3@3 sentryN": {
              "hitRays": 337,
              "stretchHash": "0e75e27d",
              "stretches": 385,
              "totalLength": "92.420466",
              "triggerMax": "25.000000",
              "triggerMin": "5.578873",
            },
            "lidar-golden-3@3 spawn": {
              "hitRays": 344,
              "stretchHash": "0113990a",
              "stretches": 373,
              "totalLength": "77.653782",
              "triggerMax": "23.718842",
              "triggerMin": "2.644868",
            },
          }
        `);
    });
});
