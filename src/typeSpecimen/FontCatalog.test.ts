import { describe, expect, it } from 'vitest';
import { cssFamily, filterCatalog, fontsourceFileUrl, googleSpecimenUrl, parseFontsourceCatalog, previewWeight, type CatalogFont } from './FontCatalog';

const RAW = [
    { id: 'share-tech', family: 'Share Tech', subsets: ['latin'], weights: [400], defSubset: 'latin', category: 'sans-serif', license: 'OFL-1.1', type: 'google' },
    { id: 'orbitron', family: 'Orbitron', weights: [400, 500, 700], category: 'sans-serif', license: 'OFL-1.1', type: 'google' },
    { id: 'abel-bold', family: 'Bold Only', weights: [700], category: 'display', license: 'OFL-1.1', type: 'google' },
    { id: 'material-icons', family: 'Material Icons', category: 'other', type: 'icons' },
    { id: 'some-open-font', family: 'Some "Open" Font', category: 'serif', license: 'OFL-1.1', type: 'other', defSubset: 'latin' },
    { id: 'evil', family: 'a;b{}', category: 'serif', type: 'google' },
    { family: 'No id' },
    null,
    'text',
];

describe('parseFontsourceCatalog', () => {
    const fonts = parseFontsourceCatalog(RAW);

    it('keeps real families, drops icons, unsafe Google names and malformed rows', () => {
        expect(fonts.map(f => f.id)).toEqual(['abel-bold', 'orbitron', 'share-tech', 'some-open-font']);
    });

    it('reads category, licence and source, with defaults', () => {
        expect(fonts.find(f => f.id === 'share-tech')).toMatchObject({ category: 'sans-serif', license: 'OFL-1.1', source: 'google', subset: 'latin' });
        expect(fonts.find(f => f.id === 'some-open-font')?.source).toBe('fontsource');
    });

    it.each([undefined, null, {}, 'x', 5, []])('gives an empty list for %j', raw => {
        expect(parseFontsourceCatalog(raw)).toEqual([]);
    });
});

describe('filterCatalog', () => {
    const fonts = parseFontsourceCatalog(RAW);
    it('matches every word of the search, in any case', () => {
        expect(filterCatalog(fonts, 'share TECH', 'any').map(f => f.id)).toEqual(['share-tech']);
        expect(filterCatalog(fonts, '', 'any')).toHaveLength(4);
    });
    it('filters by category', () => {
        expect(filterCatalog(fonts, '', 'display').map(f => f.id)).toEqual(['abel-bold']);
        expect(filterCatalog(fonts, 'orb', 'serif')).toEqual([]);
    });
});

describe('weights and urls', () => {
    const font = (over: Partial<CatalogFont>): CatalogFont => ({ id: 'x', family: 'X', category: 'serif', license: '', source: 'fontsource', subset: 'latin', weights: [], ...over });
    it('previews 400, else the nearest weight', () => {
        expect(previewWeight(font({ weights: [300, 400, 700] }))).toBe(400);
        expect(previewWeight(font({ weights: [700, 900] }))).toBe(700);
        expect(previewWeight(font({ weights: [100, 300] }))).toBe(300);
        expect(previewWeight(font({}))).toBe(400);
    });
    it('builds the Fontsource file url', () => {
        expect(fontsourceFileUrl(font({ id: 'some-open-font', weights: [700] }))).toBe('https://cdn.jsdelivr.net/fontsource/fonts/some-open-font@latest/latin-700-normal.woff2');
    });
    it('quotes family names safely', () => {
        expect(cssFamily('Some "Open" Font')).toBe('"Some Open Font", serif');
        expect(googleSpecimenUrl('Share Tech')).toBe('https://fonts.google.com/specimen/Share+Tech');
    });
});
