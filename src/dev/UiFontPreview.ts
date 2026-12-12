import { googleFontsCssUrl } from '../config/GoogleFontParam';
import { UI_FONT_CANDIDATES, UI_FONT_DIR, uiFontCandidate, type UiFontId, type UiFontScope } from '../config/UiFontCandidates';

/**
 * `?debug&font=<id>` (#189): shows a candidate UI font (`UiFontCandidates`) on the real intro, pause menu, Modes
 * drawer, HUD and transition cards, without touching their code. One injected stylesheet: an `@font-face` per
 * candidate and an `!important` family rule on the overlays' roots (beats their inline `fontFamily`; the buttons'
 * `font: inherit` follows). `?debug` only (`DebugOverlay` calls it): normal play never loads these files.
 */

/** The big titles: the intro's ECHOES and a card's DEPTH N (`TransitionOverlay` tags it). */
const TITLE_SELECTORS = ['.echoes-intro__title', '.echoes-modes__title', '[data-echoes-font="title"]'];

/** Every UI root whose text inherits the family. */
const ALL_SELECTORS = [
    '.echoes-intro', '.echoes-modes', '.echoes-hud', '.echoes-sound-prompt', '.echoes-practice-hint',
    '[data-echoes="transition-cover"]', ...TITLE_SELECTORS,
];

const STYLE_ID = 'echoes-ui-font-preview';

/** The `@font-face` rules for every candidate (the browser downloads only the family a rule uses). */
export function uiFontFaces(dir: string = UI_FONT_DIR): string {
    return UI_FONT_CANDIDATES.map(c =>
        `@font-face { font-family: "${c.id}"; src: url("${dir}/${c.id}.woff2") format("woff2"); font-display: block; }`,
    ).join('\n');
}

/** The stylesheet for one candidate and scope; empty for `current` (the game's own font). Pure. */
export function uiFontPreviewCss(id: UiFontId, scope: UiFontScope): string {
    const candidate = uiFontCandidate(id);
    if (!candidate) return '';
    const selectors = (scope === 'title' ? TITLE_SELECTORS : ALL_SELECTORS).join(', ');
    return `${uiFontFaces()}\n${selectors} { font-family: "${candidate.id}", serif !important; }`;
}

/** Applies (or, for `current`, removes) the preview stylesheet. */
export function applyUiFontPreview(id: UiFontId, scope: UiFontScope): void {
    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    const css = uiFontPreviewCss(id, scope);
    if (!css) {
        style?.remove();
        return;
    }
    if (!style) {
        style = document.createElement('style');
        style.id = STYLE_ID;
        document.head.append(style);
    }
    style.textContent = css;
}

const GOOGLE_STYLE_ID = 'echoes-ui-font-google';
const GOOGLE_LINK_ID = 'echoes-ui-font-google-css';

/** The stylesheet for any two font families: `text` on every UI root, `title` on the titles (later rule, so it wins). Pure. */
export function googleFontRolesCss(title: string | null, text: string | null): string {
    const rules: string[] = [];
    if (text) rules.push(`${ALL_SELECTORS.join(', ')} { font-family: "${text}", serif !important; }`);
    if (title) rules.push(`${TITLE_SELECTORS.join(', ')} { font-family: "${title}", serif !important; }`);
    return rules.join('\n');
}

/**
 * `?debug&gfont=` / `gtitle=` (the font browser's "Open in game"): loads any Google font by name from Google's CSS API
 * and puts it on the live overlays: `text` on every UI root, `title` on the titles only. Either null leaves that role
 * as it is; both null removes the preview. The names are already clean (`parseFamilyParam`).
 */
export function applyGoogleFontPreview(title: string | null, text: string | null): void {
    document.getElementById(GOOGLE_LINK_ID)?.remove();
    document.getElementById(GOOGLE_STYLE_ID)?.remove();
    const families = [...new Set([title, text].filter((f): f is string => f !== null))];
    if (families.length === 0) return;
    const link = document.createElement('link');
    link.id = GOOGLE_LINK_ID;
    link.rel = 'stylesheet';
    link.href = googleFontsCssUrl(families);
    const style = document.createElement('style');
    style.id = GOOGLE_STYLE_ID;
    style.textContent = googleFontRolesCss(title, text);
    document.head.append(link, style);
}
