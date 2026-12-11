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
              "hitRays": 311,
              "stretchHash": "9153c0fe",
              "stretches": 332,
              "totalLength": "73.283008",
              "triggerMax": "24.945140",
              "triggerMin": "3.610014",
            },
            "bench-depth-6@6 sentryN": {
              "hitRays": 350,
              "stretchHash": "24a214c9",
              "stretches": 384,
              "totalLength": "63.456043",
              "triggerMax": "24.875639",
              "triggerMin": "2.295324",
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
              "hitRays": 360,
              "stretchHash": "49ef593a",
              "stretches": 391,
              "totalLength": "54.335562",
              "triggerMax": "24.142505",
              "triggerMin": "0.875967",
            },
            "lidar-golden-1@1 sentryN": {
              "hitRays": 356,
              "stretchHash": "6845abef",
              "stretches": 396,
              "totalLength": "68.826564",
              "triggerMax": "25.000000",
              "triggerMin": "1.500228",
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
              "hitRays": 304,
              "stretchHash": "22adeece",
              "stretches": 334,
              "totalLength": "74.747073",
              "triggerMax": "25.000000",
              "triggerMin": "1.500228",
            },
            "lidar-golden-3@3 sentryN": {
              "hitRays": 302,
              "stretchHash": "38bf4689",
              "stretches": 332,
              "totalLength": "72.195715",
              "triggerMax": "25.000000",
              "triggerMin": "0.875967",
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
