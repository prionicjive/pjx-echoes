import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UI_FONT_CANDIDATES, UI_FONT_DIR, UI_FONT_IDS, isUiFontId } from '../config/UiFontCandidates';
import { googleFontRolesCss, uiFontPreviewCss } from './UiFontPreview';

const publicPath = (served: string) => new URL(`../../public${served}`, import.meta.url);

describe('UI font candidates (#189)', () => {
    it.each(UI_FONT_CANDIDATES.map(c => c.id))('%s ships its woff2 and its OFL licence text', id => {
        expect(existsSync(publicPath(`${UI_FONT_DIR}/${id}.woff2`)), 'woff2').toBe(true);
        const licence = readFileSync(publicPath(`${UI_FONT_DIR}/${id}-OFL.txt`), 'utf8');
        expect(licence).toContain('SIL OPEN FONT LICENSE Version 1.1');
    });

    it('lists the game font first and every id once', () => {
        expect(UI_FONT_IDS[0]).toBe('current');
        expect(new Set(UI_FONT_IDS).size).toBe(UI_FONT_IDS.length);
        expect(isUiFontId('cinzel')).toBe(true);
        expect(isUiFontId('Cinzel')).toBe(false);
    });
});

describe('uiFontPreviewCss', () => {
    it('is empty for the game font', () => {
        expect(uiFontPreviewCss('current', 'all')).toBe('');
    });

    it('titles only: the intro title and the card title, not the intro root', () => {
        const css = uiFontPreviewCss('marcellus', 'title');
        const rule = css.split('\n').at(-1)!;
        expect(rule).toContain('.echoes-intro__title');
        expect(rule).toContain('[data-echoes-font="title"]');
        expect(rule).not.toMatch(/\.echoes-intro[ ,]/);
        expect(rule).toContain('font-family: "marcellus", serif !important');
    });

    it('all UI: every overlay root', () => {
        const rule = uiFontPreviewCss('cinzel', 'all').split('\n').at(-1)!;
        for (const sel of ['.echoes-intro,', '.echoes-hud', '.echoes-modes', '[data-echoes="transition-cover"]']) expect(rule).toContain(sel);
    });
});

describe('googleFontRolesCss', () => {
    it('is empty with no fonts', () => {
        expect(googleFontRolesCss(null, null)).toBe('');
    });

    it('puts the text font on every root and the title font on the titles, last so it wins', () => {
        const css = googleFontRolesCss('Orbitron', 'Share Tech');
        const [text, title] = css.split('\n');
        expect(text).toContain('.echoes-intro,');
        expect(text).toContain('font-family: "Share Tech", serif !important');
        expect(title).toContain('.echoes-intro__title');
        expect(title).not.toContain('.echoes-hud');
        expect(title).toContain('font-family: "Orbitron", serif !important');
    });

    it('a title alone leaves the text roots alone', () => {
        expect(googleFontRolesCss('Orbitron', null).split('\n')).toHaveLength(1);
    });
});
