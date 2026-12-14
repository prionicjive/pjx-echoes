/**
 * Which navigations the service worker answers with the precached game shell (pure; used by `sw.ts`).
 *
 * Workbox tests these against `pathname + search`, so a file test must look at the path alone:
 * `/playtest.html?t=<id>` (the playtest page's carry-to-another-device link) once matched no
 * "ends in an extension" rule and loaded the game instead of the page.
 */
export const SHELL_NAVIGATION_DENYLIST: readonly RegExp[] = [
    /^\/particles\.html/,
    // Any path with a file extension (playtest.html, entities.html, ...), whatever the query
    /^[^?]*\.[a-z0-9]+(\?|$)/i,
];

/** True when a navigation to `pathnameAndSearch` gets the game shell (`index.html`). */
export function servesGameShell(pathnameAndSearch: string): boolean {
    return !SHELL_NAVIGATION_DENYLIST.some((re) => re.test(pathnameAndSearch));
}
