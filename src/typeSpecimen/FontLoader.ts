import { UI_FONT_DIR } from '../config/UiFontCandidates';
import { googleFontsCssUrl } from '../config/GoogleFontParam';
import { fontsourceFileUrl, type CatalogFont } from './FontCatalog';

/**
 * Loads a `CatalogFont` into this page (#189 font browser), once per font: Google's CSS API for Google families,
 * Fontsource's CDN file for the others, the page's own woff2 for the bundled shortlist, and a `FontFace` made from a
 * file you pick (never uploaded anywhere: it stays in this tab). Resolves when the font can be drawn; a font that
 * fails to load resolves too (the sample keeps its fallback face) after logging why.
 */

const loading = new Map<string, Promise<void>>();

function loadGoogleCss(family: string): Promise<void> {
    return new Promise(resolve => {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = googleFontsCssUrl([family]);
        link.addEventListener('load', () => {
            document.fonts.load(`16px "${family}"`).then(() => resolve(), () => resolve());
        });
        link.addEventListener('error', () => resolve());
        document.head.append(link);
    });
}

async function loadFace(family: string, source: string | ArrayBuffer): Promise<void> {
    const face = new FontFace(family, typeof source === 'string' ? `url("${source}")` : source);
    document.fonts.add(await face.load());
}

/** Loads the font for sample drawing; calling it again for the same font returns the first call's promise. */
export function loadCatalogFont(font: CatalogFont): Promise<void> {
    const key = `${font.source}:${font.id}`;
    let pending = loading.get(key);
    if (!pending) {
        const load = font.source === 'google' ? loadGoogleCss(font.family)
            : font.source === 'bundled' ? loadFace(font.family, `${UI_FONT_DIR}/${font.id}.woff2`)
            : font.source === 'fontsource' ? loadFace(font.family, fontsourceFileUrl(font))
            : Promise.resolve(); // 'local' fonts are loaded when added
        pending = load.catch(err => { console.warn(`Font ${font.family} did not load`, err); });
        loading.set(key, pending);
    }
    return pending;
}

/** A font file picked from disk as a catalog entry (OTF, TTF, WOFF or WOFF2); rejects when the browser cannot read it. */
export async function addLocalFont(file: File): Promise<CatalogFont> {
    const family = `Local ${file.name.replace(/\.[^.]+$/, '')}`;
    await loadFace(family, await file.arrayBuffer());
    return { id: `local:${file.name}`, family, category: 'other', license: '', source: 'local', subset: 'latin', weights: [] };
}
