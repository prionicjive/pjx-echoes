/**
 * Cave links (#145, PLAY-3): a URL that reopens the exact cave someone is playing, so a playtester can send the cave
 * they hit a problem in (or a family "cave of the day"). A cave is its seed plus its depth: the depth scales the
 * generator, so a seed alone builds a different cave on a device with other saved progress.
 *
 * The link is `?seed=<seed>&depth=<N>`. Outside `?debug` the depth counts only beside a seed (a bare `?depth=` stays
 * a `?debug` tool, parsed by `DebugFlags`). Both are one-shot overrides for the first procedural cave (`GameFlow`):
 * never saved, so opening a link leaves the device's own progress as it was. The caves after it go on from the linked
 * depth for the rest of the visit (`GameFlow.linkedNextDepth`).
 *
 * A shared link can also set how the visit plays (`parseVisitParams`): `&skip=tutorial&wander=1&sight=full`.
 *
 * Pure module (no `window` / `document`): `World` passes `location.search` and the page address in.
 * The `?debug` panel's Cave link button copies one (`DebugOverlayHooks.caveLink`).
 */

import type { ModeSettingsData } from '../storage/ModeSettings.ts';

export interface CaveKeyParams {
    seed: string;
    depth: number;
}

/** Highest `?depth=` accepted (depth scaling is capped long before this; it only rejects junk). */
const MAX_DEPTH_PARAM = 999;

/** `?depth=N` as a whole number in 1..MAX_DEPTH_PARAM, else null (`0`, `-1`, `2.5`, `1e3`, `abc`, empty). */
export function parseDepthParam(search: string): number | null {
    const raw = new URLSearchParams(search).get('depth');
    if (raw === null || !/^\d+$/.test(raw)) return null;
    const depth = Number(raw);
    return depth >= 1 && depth <= MAX_DEPTH_PARAM ? depth : null;
}

/**
 * The cave a page was opened on: `seed` is `?seed=` (null when absent or empty); `depth` is `?depth=` only when a
 * seed came with it, else null (the device's saved progress decides, or `?debug&depth=`).
 */
export function parseCaveLink(search: string): { seed: string | null; depth: number | null } {
    const seed = new URLSearchParams(search).get('seed') || null;
    return { seed, depth: seed === null ? null : parseDepthParam(search) };
}

/** How a shared link sets up this visit only; nothing here is saved. */
export interface VisitParams {
    /** `?skip=tutorial`: a first-time player is not sent through the tutorial rooms. */
    skipTutorial: boolean;
    /** `?wander=1` (Wander Mode) and `?sight=full` (Full Sight), laid over the saved modes (`ModeSettings`). */
    modes: Partial<ModeSettingsData>;
}

/** The visit params of a shared link. Each works alone, with or without a cave; any other value is ignored. */
export function parseVisitParams(search: string): VisitParams {
    const params = new URLSearchParams(search);
    const modes: Partial<ModeSettingsData> = {};
    if (params.get('wander') === '1') modes.wander = true;
    if (params.get('sight') === 'full') modes.unmasked = true;
    return { skipTutorial: params.get('skip') === 'tutorial', modes };
}

/**
 * The link to a cave: `pageUrl` without its query or fragment (so `?debug` and friends are not passed on), then
 * `?seed=&depth=`. A seed the link cannot carry (empty) or a depth `parseDepthParam` would refuse throws: callers
 * only offer links for a live procedural cave.
 */
export function buildCaveLink(pageUrl: string, cave: CaveKeyParams): string {
    if (!cave.seed) throw new Error('A cave link needs a seed');
    if (!Number.isInteger(cave.depth) || cave.depth < 1 || cave.depth > MAX_DEPTH_PARAM) {
        throw new Error(`A cave link needs a depth in 1..${MAX_DEPTH_PARAM}, got ${cave.depth}`);
    }
    const url = new URL(pageUrl);
    url.search = new URLSearchParams({ seed: cave.seed, depth: String(cave.depth) }).toString();
    url.hash = '';
    return url.toString();
}
