/**
 * Pure helpers for the dev leak check (no PIXI / GSAP / DOM): formatting a sample and spotting metrics
 * that keep climbing across level resets. A sample is taken between level detach and attach, when
 * nothing level-owned should exist, so every metric is expected to stay flat once pools have warmed up.
 */

/** Metric name -> value; null when a probe is unavailable (e.g. a private PIXI field changed). */
export type LeakSample = Record<string, number | null>;

/**
 * Metrics whose last `window` samples never decrease and end higher than they started (a steady climb).
 * Metrics listed in `ignore` (e.g. particle pools that grow up to a cap by design) are skipped.
 * `drivenBy` maps a metric to the metric that legitimately drives it (e.g. `spriteCache` -> `pooled`: each
 * pooled burst holds its particle sprites in PIXI's sprite cache). A driven metric is not judged while its
 * driver also rose over the same window, so pool warm-up is not reported; once the driver levels off, a
 * metric that keeps climbing is reported again.
 */
export function findDriftingMetrics(
    samples: readonly LeakSample[],
    window = 5,
    ignore: readonly string[] = [],
    drivenBy: Readonly<Record<string, string>> = {},
): string[] {
    if (window < 2 || samples.length < window) return [];
    const recent = samples.slice(-window);
    const numbersOf = (key: string): number[] | null => {
        const values = recent.map(s => s[key]);
        return values.some(v => v === null || v === undefined) ? null : values as number[];
    };
    const drifting: string[] = [];
    for (const key of Object.keys(recent[recent.length - 1])) {
        if (ignore.includes(key)) continue;
        const nums = numbersOf(key);
        if (!nums) continue;
        let monotonic = true;
        for (let i = 1; i < nums.length; i++) {
            if (nums[i] < nums[i - 1]) { monotonic = false; break; }
        }
        if (!monotonic || nums[nums.length - 1] <= nums[0]) continue;

        const driver = drivenBy[key];
        const driverNums = driver === undefined ? null : numbersOf(driver);
        if (driverNums && driverNums[driverNums.length - 1] > driverNums[0]) continue; // still warming up
        drifting.push(key);
    }
    return drifting;
}

/** `[leak] reset #3  gsapTweens=4 orphans=0 | textures=12 ...`: groups are joined with ` | `. */
export function formatLeakLine(label: string, groups: readonly LeakSample[]): string {
    const fmt = (g: LeakSample) => Object.entries(g).map(([k, v]) => `${k}=${v ?? 'n/a'}`).join(' ');
    return `[leak] ${label}  ${groups.map(fmt).join(' | ')}`;
}
