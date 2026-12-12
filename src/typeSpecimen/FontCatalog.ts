import { parseFamilyParam } from '../config/GoogleFontParam';

/**
 * The font browser's catalog (#189), pure: Fontsource's public list (api.fontsource.org/v1/fonts: every Google Font
 * plus other open-licensed families, with category and licence) parsed into `CatalogFont`s, filtered by a search box
 * and a category. A response of any other shape yields an empty list, never a throw: the page then falls back to the
 * shortlist and the "add by name" box.
 */

export const FONT_CATEGORIES = ['sans-serif', 'serif', 'display', 'monospace', 'handwriting'] as const;

export type FontCategory = (typeof FONT_CATEGORIES)[number] | 'other';

export const CATEGORY_LABELS: Record<FontCategory | 'any', string> = {
    any: 'All', 'sans-serif': 'Sans', serif: 'Serif', display: 'Display', monospace: 'Mono', handwriting: 'Script', other: 'Other',
};

/** Where a font's file comes from: Google's CSS API, Fontsource's CDN (families Google does not host), or this page's own files. */
type FontSource = 'google' | 'fontsource' | 'bundled' | 'local';

export interface CatalogFont {
    /** Fontsource id (`share-tech`), the bundled candidate id, or `local:<file>`. */
    readonly id: string;
    readonly family: string;
    readonly category: FontCategory;
    /** SPDX-style licence as listed (`OFL-1.1`, `Apache-2.0`, `UFL-1.0`), or '' when unknown. */
    readonly license: string;
    readonly source: FontSource;
    readonly subset: string;
    /** Weights the family ships; the preview loads 400 when it exists, else the nearest. */
    readonly weights: readonly number[];
}

function asCategory(value: unknown): FontCategory {
    return (FONT_CATEGORIES as readonly unknown[]).includes(value) ? (value as FontCategory) : 'other';
}

/** Fontsource's `/v1/fonts` array as `CatalogFont`s, sorted by name; icon fonts and anything malformed are dropped. */
export function parseFontsourceCatalog(raw: unknown): CatalogFont[] {
    if (!Array.isArray(raw)) return [];
    const fonts: CatalogFont[] = [];
    for (const item of raw as unknown[]) {
        if (typeof item !== 'object' || item === null) continue;
        const f = item as Record<string, unknown>;
        if (typeof f.id !== 'string' || typeof f.family !== 'string') continue;
        if (f.type === 'icons') continue;
        const google = f.type === 'google' || f.type === undefined;
        // Google loads by name from a URL: only a plain family name passes
        if (google && parseFamilyParam(f.family) === null) continue;
        const weights = Array.isArray(f.weights) ? (f.weights as unknown[]).filter((w): w is number => typeof w === 'number') : [];
        fonts.push({
            id: f.id,
            family: f.family,
            category: asCategory(f.category),
            license: typeof f.license === 'string' ? f.license : '',
            source: google ? 'google' : 'fontsource',
            subset: typeof f.defSubset === 'string' ? f.defSubset : 'latin',
            weights,
        });
    }
    return fonts.sort((a, b) => a.family.localeCompare(b.family));
}

/** The weight to preview: 400 when the family has it, else the nearest, else 400. */
export function previewWeight(font: CatalogFont): number {
    if (font.weights.length === 0 || font.weights.includes(400)) return 400;
    return [...font.weights].sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400))[0];
}

/** Fontsource CDN file for a font Google does not host (`source: 'fontsource'`). */
export function fontsourceFileUrl(font: CatalogFont): string {
    return `https://cdn.jsdelivr.net/fontsource/fonts/${font.id}@latest/${font.subset}-${previewWeight(font)}-normal.woff2`;
}

/** Fonts whose name contains every word of `query` (case-insensitive), in the category (`any` = all). */
export function filterCatalog(fonts: readonly CatalogFont[], query: string, category: FontCategory | 'any'): CatalogFont[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return fonts.filter(f => (category === 'any' || f.category === category) && words.every(w => f.family.toLowerCase().includes(w)));
}

/** A CSS font-family value for a family name: quoted, with a serif fallback. */
export function cssFamily(family: string): string {
    return `"${family.replace(/["\\]/g, '')}", serif`;
}

/** Links one font to Google Fonts' specimen page (its licence is listed there). */
export function googleSpecimenUrl(family: string): string {
    return `https://fonts.google.com/specimen/${family.replace(/ /g, '+')}`;
}
