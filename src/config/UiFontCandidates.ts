/**
 * Free typefaces with Quadrata-like letterforms (#189: Roman square capitals, the flared glyphic feel of Friz
 * Quadrata), to try as the UI font before one is picked. Pure data (no DOM): `DebugFlags` parses
 * `?debug&font=<id>&fontScope=title|all` with these, `dev/UiFontPreview` applies one to the live intro, pause menu,
 * HUD and cards, and the type specimen page (`/type.html`) shows them all side by side.
 *
 * Every candidate is SIL Open Font License 1.1, from the Google Fonts library: free to use, embed and ship in a sold
 * game, no royalties; the licence text has to travel with the font (`<id>-OFL.txt` beside each file). The files in
 * `public/assets/fonts/candidates/` are Google Fonts' Latin subsets, for previewing only. When one is picked, ship the
 * unmodified TTF from github.com/google/fonts instead: a subset is a Modified Version under the OFL, which may not
 * keep a Reserved Font Name (`reservedName` below), and add it to the #119 licensing audit.
 */

export interface UiFontCandidate {
    /** URL value (`?font=`), the file name stem and the CSS family name. */
    readonly id: string;
    /** The typeface's published name. */
    readonly name: string;
    readonly designer: string;
    /** The OFL Reserved Font Name, when its licence sets one (a modified copy must be renamed). */
    readonly reservedName?: string;
    /** The Google Fonts specimen. */
    readonly source: string;
    /** Why it is on the list, in one line. */
    readonly note: string;
    /** True when the face has no lowercase (caps or small caps for every letter): it reads as all caps. */
    readonly capsOnly: boolean;
}

/** Shown first everywhere: the font the game uses today (`TransitionConfig.fontFamily`). */
export const CURRENT_UI_FONT = 'current';

/** Directory (served path) of the candidate files. */
export const UI_FONT_DIR = '/assets/fonts/candidates';

export const UI_FONT_LICENSE = 'SIL Open Font License 1.1';

export const UI_FONT_CANDIDATES = [
    {
        id: 'marcellus', name: 'Marcellus', designer: 'Brian J. Bonislawsky (Astigmatic)', reservedName: 'Marcellus',
        source: 'https://fonts.google.com/specimen/Marcellus',
        note: 'Flared glyphic serifs on Roman capitals: the closest free cousin of Friz Quadrata.', capsOnly: false,
    },
    {
        id: 'marcellussc', name: 'Marcellus SC', designer: 'Brian J. Bonislawsky (Astigmatic)', reservedName: 'Marcellus',
        source: 'https://fonts.google.com/specimen/Marcellus+SC',
        note: 'Marcellus with small caps for lowercase: every line reads as an inscription.', capsOnly: true,
    },
    {
        id: 'cinzel', name: 'Cinzel', designer: 'Natanael Gama',
        source: 'https://fonts.google.com/specimen/Cinzel',
        note: 'Classical Roman square capitals cut in stone: the literal Quadrata, sharper and more formal.', capsOnly: true,
    },
    {
        id: 'forum', name: 'Forum', designer: 'Denis Masharov', reservedName: 'Forum',
        source: 'https://fonts.google.com/specimen/Forum',
        note: 'Antique Roman proportions with a quiet lowercase; calm at small sizes.', capsOnly: false,
    },
    {
        id: 'tenorsans', name: 'Tenor Sans', designer: 'Denis Masharov', reservedName: 'Tenor',
        source: 'https://fonts.google.com/specimen/Tenor+Sans',
        note: 'A flared humanist sans: Quadrata proportions without serifs, the most legible in the HUD.', capsOnly: false,
    },
    {
        id: 'belleza', name: 'Belleza', designer: 'Eduardo Tunni',
        source: 'https://fonts.google.com/specimen/Belleza',
        note: 'Humanist sans drawn from classic Roman forms, with a little flare at the stroke ends.', capsOnly: false,
    },
    {
        id: 'aboreto', name: 'Aboreto', designer: 'Dominik Jáger',
        source: 'https://fonts.google.com/specimen/Aboreto',
        note: 'Wide, airy display caps with tiny serifs; striking for ECHOES, too wide for long lines.', capsOnly: true,
    },
    {
        id: 'metamorphous', name: 'Metamorphous', designer: 'James Grieshaber (Sorkin Type)', reservedName: 'Metamorphous',
        source: 'https://fonts.google.com/specimen/Metamorphous',
        note: 'Roman capitals with a gothic edge: the most fantasy-game of the set.', capsOnly: false,
    },
    {
        id: 'bellefair', name: 'Bellefair', designer: 'Nick Shinn, Liron Lavi Turkenich',
        source: 'https://fonts.google.com/specimen/Bellefair',
        note: 'High-contrast, slender Roman; elegant and light, best for the title.', capsOnly: false,
    },
    {
        id: 'cormorantsc', name: 'Cormorant SC', designer: 'Christian Thalmann',
        source: 'https://fonts.google.com/specimen/Cormorant+SC',
        note: 'Garalde small caps with sharp wedge serifs; bookish, very fine at large sizes.', capsOnly: true,
    },
] as const satisfies readonly UiFontCandidate[];

export type UiFontId = typeof CURRENT_UI_FONT | (typeof UI_FONT_CANDIDATES)[number]['id'];

/** `current` first, then the candidates in list order (the `?debug` Font button's cycle). */
export const UI_FONT_IDS: readonly UiFontId[] = [CURRENT_UI_FONT, ...UI_FONT_CANDIDATES.map(c => c.id)];

export function isUiFontId(id: string | null): id is UiFontId {
    return (UI_FONT_IDS as readonly string[]).includes(id ?? '');
}

/** Where a candidate applies: the big titles only (ECHOES, DEPTH N), or every line of UI text. */
const UI_FONT_SCOPES = ['title', 'all'] as const;

export type UiFontScope = (typeof UI_FONT_SCOPES)[number];

export function isUiFontScope(scope: string | null): scope is UiFontScope {
    return (UI_FONT_SCOPES as readonly string[]).includes(scope ?? '');
}

export function uiFontCandidate(id: UiFontId): UiFontCandidate | null {
    return UI_FONT_CANDIDATES.find(c => c.id === id) ?? null;
}
