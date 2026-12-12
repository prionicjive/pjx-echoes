/**
 * Google Fonts by name (#189), pure: the font browser (`/type.html`) and `?debug&gfont=<Family>&gtitle=<Family>` name a
 * font family, and the game's `?debug` overlay loads it from Google's CSS API. A name goes into a URL and a CSS rule,
 * so only a plain family name passes: letters, digits, spaces and hyphens ("Share Tech", "Cormorant SC", "M PLUS 1p").
 */

const FAMILY_NAME = /^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/;

/** A clean family name from a URL parameter or a text box, or null (empty, too long, or any other character). */
export function parseFamilyParam(raw: string | null): string | null {
    const name = (raw ?? '').trim().replace(/\s+/g, ' ');
    return FAMILY_NAME.test(name) ? name : null;
}

/** The Google Fonts CSS API URL (regular weight, swap) for one or more families. */
export function googleFontsCssUrl(families: readonly string[]): string {
    const params = families.map(f => `family=${f.replace(/ /g, '+')}`);
    return `https://fonts.googleapis.com/css2?${params.join('&')}&display=swap`;
}
