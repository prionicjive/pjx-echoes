// Golden pin of the LIDAR scan output (stretch count, hit rays, trigger radii, loop arc-length intervals) on
// 3 caves x 3 origins. Floats are rounded to 1e-9 before hashing, so a 1-ulp libm difference between Node
// versions cannot fail it, while any real change to the rays or the contour walk does.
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
              "stretchHash": "fd76e682",
              "stretches": 315,
              "totalLength": 87.413198005,
              "triggerHash": "8fb23f44",
              "triggerMax": 25,
              "triggerMin": 2.50038082,
            },
            "bench-depth-6@6 sentryN": {
              "hitRays": 297,
              "stretchHash": "c21f1c88",
              "stretches": 316,
              "totalLength": 88.424758788,
              "triggerHash": "7367d7db",
              "triggerMax": 25,
              "triggerMin": 5.500837804,
            },
            "bench-depth-6@6 spawn": {
              "hitRays": 320,
              "stretchHash": "fe77e12b",
              "stretches": 332,
              "totalLength": 51.359060432,
              "triggerHash": "219b8fd8",
              "triggerMax": 24.272535485,
              "triggerMin": 0.875966537,
            },
            "lidar-golden-1@1 sentry0": {
              "hitRays": 340,
              "stretchHash": "06c19428",
              "stretches": 354,
              "totalLength": 65.742792618,
              "triggerHash": "6f4b2481",
              "triggerMax": 24.975189199,
              "triggerMin": 2.50038082,
            },
            "lidar-golden-1@1 sentryN": {
              "hitRays": 360,
              "stretchHash": "974357e1",
              "stretches": 370,
              "totalLength": 56.714170418,
              "triggerHash": "2b11badc",
              "triggerMax": 22.040949262,
              "triggerMin": 2.50038082,
            },
            "lidar-golden-1@1 spawn": {
              "hitRays": 353,
              "stretchHash": "8cfcccc6",
              "stretches": 363,
              "totalLength": 38.026943359,
              "triggerHash": "7426b44e",
              "triggerMax": 22.36163191,
              "triggerMin": 0.500076164,
            },
            "lidar-golden-3@3 sentry0": {
              "hitRays": 318,
              "stretchHash": "1164415e",
              "stretches": 334,
              "totalLength": 51.915783584,
              "triggerHash": "89d96807",
              "triggerMax": 25,
              "triggerMin": 1.707362481,
            },
            "lidar-golden-3@3 sentryN": {
              "hitRays": 337,
              "stretchHash": "e1e9473e",
              "stretches": 360,
              "totalLength": 92.420466301,
              "triggerHash": "69bf965c",
              "triggerMax": 25,
              "triggerMin": 5.578872998,
            },
            "lidar-golden-3@3 spawn": {
              "hitRays": 344,
              "stretchHash": "bdc13a1a",
              "stretches": 357,
              "totalLength": 77.653781698,
              "triggerHash": "daa15a09",
              "triggerMax": 23.718842021,
              "triggerMin": 2.644867789,
            },
          }
        `);
    });
});
