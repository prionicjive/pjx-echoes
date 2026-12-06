/**
 * Pure menu-navigation logic for the intro / pause screen (no PIXI, DOM, Config or timers):
 * spatial focus movement over measured rects, the device-independent `MenuIntent`, the keyboard mapping and
 * the "what does this intent do" decision. `IntroOverlay` owns the DOM glue; `MenuPad` turns a gamepad into intents.
 */

export type NavDir = 'up' | 'down' | 'left' | 'right';

/** Device-independent menu input: a move, the confirm button (A / Enter / Space), back (B / Esc) or Start. */
export type MenuIntent = NavDir | 'confirm' | 'back' | 'start';

export const isNavDir = (intent: MenuIntent): intent is NavDir =>
    intent === 'up' || intent === 'down' || intent === 'left' || intent === 'right';

/** An element's box in viewport px (a `getBoundingClientRect()` snapshot). */
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** Slack (px) for "strictly beside": hover lifts and transforms must not make a same-row neighbour look above. */
const SIDE_TOLERANCE = 4;
/** Minimum shared span (px) for two rects to count as lying in the same row / column. */
const MIN_OVERLAP = 1;
/** In the Up/Down fallback a sideways offset costs this many times a vertical one. */
const PERPENDICULAR_WEIGHT = 2;

const isHorizontal = (dir: NavDir) => dir === 'left' || dir === 'right';

function overlap(aStart: number, aSize: number, bStart: number, bSize: number): number {
    return Math.min(aStart + aSize, bStart + bSize) - Math.max(aStart, bStart);
}

/** True when `b` lies wholly (within tolerance) on the `dir` side of `a`. */
function isBeyond(a: Rect, b: Rect, dir: NavDir): boolean {
    switch (dir) {
        case 'up': return b.y + b.h <= a.y + SIDE_TOLERANCE;
        case 'down': return b.y >= a.y + a.h - SIDE_TOLERANCE;
        case 'left': return b.x + b.w <= a.x + SIDE_TOLERANCE;
        case 'right': return b.x >= a.x + a.w - SIDE_TOLERANCE;
    }
}

/**
 * Next element in direction `dir` from `rects[from]`, or null when there is nothing that way.
 *
 * Geometric rather than a hard-coded grid, because the skin cards reflow (2/3/5 per row) and Mute is fixed
 * to a corner. Candidates must lie wholly on that side of the current element.
 * - Left/Right stay in the row: only candidates sharing vertical span count, nearest first. At a row end the
 *   move is a no-op (no wrapping, no jumping to another row).
 * - Up/Down prefer candidates sharing horizontal span (nearest first). With none, the best of the rest by
 *   vertical distance plus a weighted sideways offset wins, so a lone control (Mute) stays reachable.
 */
export function moveFocus(rects: readonly Rect[], from: number, dir: NavDir): number | null {
    const cur = rects[from];
    if (!cur) return null;
    const horizontal = isHorizontal(dir);
    const curCx = cur.x + cur.w / 2;
    const curCy = cur.y + cur.h / 2;

    let aligned = -1, alignedPrimary = Infinity, alignedPerp = Infinity;
    let loose = -1, looseScore = Infinity;

    for (let i = 0; i < rects.length; i++) {
        if (i === from) continue;
        const r = rects[i];
        if (!isBeyond(cur, r, dir)) continue;

        const primary = horizontal ? Math.abs(r.x + r.w / 2 - curCx) : Math.abs(r.y + r.h / 2 - curCy);
        const perp = horizontal ? Math.abs(r.y + r.h / 2 - curCy) : Math.abs(r.x + r.w / 2 - curCx);
        const shared = horizontal ? overlap(cur.y, cur.h, r.y, r.h) : overlap(cur.x, cur.w, r.x, r.w);

        if (shared > MIN_OVERLAP) {
            if (primary < alignedPrimary || (primary === alignedPrimary && perp < alignedPerp)) {
                aligned = i; alignedPrimary = primary; alignedPerp = perp;
            }
        } else if (!horizontal) {
            const score = primary + PERPENDICULAR_WEIGHT * perp;
            if (score < looseScore) { loose = i; looseScore = score; }
        }
    }
    if (aligned >= 0) return aligned;
    return loose >= 0 ? loose : null;
}

/** The slice of a `KeyboardEvent` the menu cares about (kept structural so tests need no DOM). */
export interface MenuKeyEvent {
    key: string;
    repeat: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
}

const KEY_DIRECTIONS: Record<string, NavDir> = {
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    w: 'up', s: 'down', a: 'left', d: 'right',
};

/**
 * Keyboard → intent. Arrows and WASD move (OS key-repeat repeats them, so no extra throttle). Enter / Space
 * confirm and Escape goes back, but only on a fresh press: a held Esc that just opened the pause menu must not
 * instantly resume it. Chords (Ctrl/Cmd/Alt) are left to the browser.
 */
export function intentForKey(e: MenuKeyEvent): MenuIntent | null {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    const dir = KEY_DIRECTIONS[e.key] ?? KEY_DIRECTIONS[e.key.toLowerCase()];
    if (dir) return dir;
    if (e.repeat) return null;
    if (e.key === 'Enter' || e.key === ' ') return 'confirm';
    if (e.key === 'Escape') return 'back';
    return null;
}

/**
 * Tab / Shift+Tab inside a trapped focus scope (the open Modes drawer): the next index, wrapping at both ends.
 * `from` is -1 when focus is outside the items (the drawer panel after a pointer open): Tab goes to the first,
 * Shift+Tab to the last. `count` must be at least 1.
 */
export function tabStep(count: number, from: number, backwards: boolean): number {
    if (from < 0 || from >= count) return backwards ? count - 1 : 0;
    return (from + (backwards ? count - 1 : 1)) % count;
}

export interface IntroContext {
    /** Re-opened mid-cave (Play reads "Resume"): back / Start resume the cave. */
    resume: boolean;
    /** An action was already taken (Play / Practice / Skip pressed): the screen is fading out. */
    started: boolean;
    /** The Modes drawer is open: navigation is trapped inside it and back / Start only close it. */
    drawerOpen?: boolean;
}

/**
 * - `move`: shift the highlight; `activate`: press the highlighted item;
 * - `play`: take the Play path (start, or resume the cave) regardless of the highlight;
 * - `closeDrawer`: close the Modes drawer only (the intro stays open).
 */
export type IntroAction = 'none' | 'move' | 'activate' | 'play' | 'closeDrawer';

/**
 * What an intent does on the intro screen. Back (Esc / B) resumes a mid-cave menu and is a safe no-op on the boot
 * screen; Start acts as Play in both (title-screen convention). While the Modes drawer is open, back and Start
 * close the drawer and never take the Play path. Once an action was taken everything is ignored.
 */
export function decideIntroAction(intent: MenuIntent, ctx: IntroContext): IntroAction {
    if (ctx.started) return 'none';
    switch (intent) {
        case 'up': case 'down': case 'left': case 'right': return 'move';
        case 'confirm': return 'activate';
        case 'back': return ctx.drawerOpen ? 'closeDrawer' : ctx.resume ? 'play' : 'none';
        case 'start': return ctx.drawerOpen ? 'closeDrawer' : 'play';
    }
}
