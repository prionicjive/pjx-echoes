import { describe, expect, it } from 'vitest';
import { googleFontsCssUrl, parseFamilyParam } from './GoogleFontParam';

describe('parseFamilyParam', () => {
    it.each([['Share Tech', 'Share Tech'], ['  Cormorant   SC ', 'Cormorant SC'], ['M PLUS 1p', 'M PLUS 1p'], ['Noto-Sans', 'Noto-Sans']])('%j -> %j', (raw, name) => {
        expect(parseFamilyParam(raw)).toBe(name);
    });
    it.each([null, '', '   ', 'a;b', '<b>', 'x"y', '-lead', 'a'.repeat(61), 'Name&family=Evil', 'a/b'])('rejects %j', raw => {
        expect(parseFamilyParam(raw)).toBeNull();
    });
});

describe('googleFontsCssUrl', () => {
    it('joins families with plus-encoded spaces', () => {
        expect(googleFontsCssUrl(['Share Tech', 'Orbitron'])).toBe('https://fonts.googleapis.com/css2?family=Share+Tech&family=Orbitron&display=swap');
    });
});
