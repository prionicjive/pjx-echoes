/**
 * Free typefaces to try as the UI font before one is picked (#189), in two styles: Quadrata-like letterforms (Roman
 * square capitals, the flared glyphic feel of Friz Quadrata) and technical 80s film-corporation faces (the Eurostile /
 * extended-sans look of the megacorps on screen). Pure data (no DOM): `DebugFlags` parses
 * `?debug&font=<id>&fontScope=title|all` with these, `dev/UiFontPreview` applies one to the live intro, pause menu,
 * HUD and cards, and the type specimen page (`/type.html`) shows them all side by side.
 *
 * Every candidate is SIL Open Font License 1.1, from the Google Fonts library: free to use, embed and ship in a sold
 * game, no royalties; the licence text has to travel with the font (`<id>-OFL.txt` beside each file). The files in
 * `public/assets/fonts/candidates/` are Google Fonts' Latin subsets, for previewing only. When one is picked, ship the
 * unmodified TTF from github.com/google/fonts instead: a subset is a Modified Version under the OFL, which may not
 * keep a Reserved Font Name (`reservedName` below), and add it to the #119 licensing audit.
 */

/** The two looks on the shortlist. */
export type UiFontStyle = 'quadrata' | 'corporate';

export const UI_FONT_STYLE_LABELS: Record<UiFontStyle, string> = { quadrata: 'Quadrata', corporate: '80s corporate' };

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
    readonly style: UiFontStyle;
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
        note: 'Flared glyphic serifs on Roman capitals: the closest free cousin of Friz Quadrata.', capsOnly: false, style: 'quadrata',
    },
    {
        id: 'marcellussc', name: 'Marcellus SC', designer: 'Brian J. Bonislawsky (Astigmatic)', reservedName: 'Marcellus',
        source: 'https://fonts.google.com/specimen/Marcellus+SC',
        note: 'Marcellus with small caps for lowercase: every line reads as an inscription.', capsOnly: true, style: 'quadrata',
    },
    {
        id: 'cinzel', name: 'Cinzel', designer: 'Natanael Gama',
        source: 'https://fonts.google.com/specimen/Cinzel',
        note: 'Classical Roman square capitals cut in stone: the literal Quadrata, sharper and more formal.', capsOnly: true, style: 'quadrata',
    },
    {
        id: 'forum', name: 'Forum', designer: 'Denis Masharov', reservedName: 'Forum',
        source: 'https://fonts.google.com/specimen/Forum',
        note: 'Antique Roman proportions with a quiet lowercase; calm at small sizes.', capsOnly: false, style: 'quadrata',
    },
    {
        id: 'tenorsans', name: 'Tenor Sans', designer: 'Denis Masharov', reservedName: 'Tenor',
        source: 'https://fonts.google.com/specimen/Tenor+Sans',
        note: 'A flared humanist sans: Quadrata proportions without serifs, the most legible in the HUD.', capsOnly: false, style: 'quadrata',
    },
    {
        id: 'belleza', name: 'Belleza', designer: 'Eduardo Tunni',
        source: 'https://fonts.google.com/specimen/Belleza',
        note: 'Humanist sans drawn from classic Roman forms, with a little flare at the stroke ends.', capsOnly: false, style: 'quadrata',
    },
    {
        id: 'aboreto', name: 'Aboreto', designer: 'Dominik Jáger',
        source: 'https://fonts.google.com/specimen/Aboreto',
        note: 'Wide, airy display caps with tiny serifs; striking for ECHOES, too wide for long lines.', capsOnly: true, style: 'quadrata',
    },
    {
        id: 'metamorphous', name: 'Metamorphous', designer: 'James Grieshaber (Sorkin Type)', reservedName: 'Metamorphous',
        source: 'https://fonts.google.com/specimen/Metamorphous',
        note: 'Roman capitals with a gothic edge: the most fantasy-game of the set.', capsOnly: false, style: 'quadrata',
    },
    {
        id: 'bellefair', name: 'Bellefair', designer: 'Nick Shinn, Liron Lavi Turkenich',
        source: 'https://fonts.google.com/specimen/Bellefair',
        note: 'High-contrast, slender Roman; elegant and light, best for the title.', capsOnly: false, style: 'quadrata',
    },
    {
        id: 'cormorantsc', name: 'Cormorant SC', designer: 'Christian Thalmann',
        source: 'https://fonts.google.com/specimen/Cormorant+SC',
        note: 'Garalde small caps with sharp wedge serifs; bookish, very fine at large sizes.', capsOnly: true, style: 'quadrata',
    },
    // ---- technical 80s film-corporation faces ----
    {
        id: 'michroma', name: 'Michroma', designer: 'Vernon Adams',
        source: 'https://fonts.google.com/specimen/Michroma',
        note: 'Wide, squared Eurostile Extended look: the starship-console, company-logo classic.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'orbitron', name: 'Orbitron', designer: 'Matt McInerney',
        source: 'https://fonts.google.com/specimen/Orbitron',
        note: 'Geometric, squared display caps; the most sci-fi computer terminal of the set.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'audiowide', name: 'Audiowide', designer: 'Brian J. Bonislawsky (Astigmatic)', reservedName: 'Audiowide',
        source: 'https://fonts.google.com/specimen/Audiowide',
        note: 'Rounded, streamlined techno logotype: 80s hardware branding.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'kronaone', name: 'Krona One', designer: 'Yvonne Schüttler', reservedName: 'Krona',
        source: 'https://fonts.google.com/specimen/Krona+One',
        note: 'Heavy extended grotesque: a corporate letterhead from the year 2019 as imagined in 1982.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'unicaone', name: 'Unica One', designer: 'Eduardo Tunni',
        source: 'https://fonts.google.com/specimen/Unica+One',
        note: 'Condensed unicase with square curves; reads like stencilled hull markings.', capsOnly: true, style: 'corporate',
    },
    {
        id: 'oxanium', name: 'Oxanium', designer: 'Severin Meyer',
        source: 'https://fonts.google.com/specimen/Oxanium',
        note: 'Squared with clipped corners; clean enough for HUD lines.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'chakrapetch', name: 'Chakra Petch', designer: 'Cadson Demak',
        source: 'https://fonts.google.com/specimen/Chakra+Petch',
        note: 'Square sans with cut corners: technical without going cartoonish.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'rajdhani', name: 'Rajdhani', designer: 'Indian Type Foundry',
        source: 'https://fonts.google.com/specimen/Rajdhani',
        note: 'Narrow, squared and light (medium weight here): mission-briefing readouts.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'quantico', name: 'Quantico', designer: 'MADType',
        source: 'https://fonts.google.com/specimen/Quantico',
        note: 'Military-industrial geometric sans with angled cuts.', capsOnly: false, style: 'corporate',
    },
    {
        id: 'sharetech', name: 'Share Tech', designer: 'Carrois Apostrophe',
        source: 'https://fonts.google.com/specimen/Share+Tech',
        note: 'Plain, engineered technical sans; the quietest of the corporate set.', capsOnly: false, style: 'corporate',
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
