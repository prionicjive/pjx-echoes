import { describe, expect, it } from 'vitest';
import { AphorismDeck, parseAphorisms } from './Aphorisms';

describe('parseAphorisms', () => {
    it('keeps one trimmed line each, dropping blanks and # comments (any line ending)', () => {
        const text = '# a comment\n  First line.  \r\n\n   \n#another\nSecond line.\r\nThird # not a comment\n';
        expect(parseAphorisms(text)).toEqual(['First line.', 'Second line.', 'Third # not a comment']);
    });

    it('an empty or comment-only file has no lines', () => {
        expect(parseAphorisms('')).toEqual([]);
        expect(parseAphorisms('# only\n\n')).toEqual([]);
    });
});

describe('AphorismDeck', () => {
    const seq = (...values: number[]) => { let i = 0; return () => values[i++ % values.length]; };

    it('uses the fallback until lines are set, and again if they are empty', () => {
        const deck = new AphorismDeck(['fallback']);
        expect(deck.next(Math.random)).toBe('fallback');
        deck.setLines(['a', 'b']);
        expect(deck.pool).toEqual(['a', 'b']);
        deck.setLines([]);
        expect(deck.next(Math.random)).toBe('fallback');
    });

    it('never repeats the previous line when there is a choice', () => {
        const deck = new AphorismDeck([]);
        deck.setLines(['a', 'b', 'c']);
        const random = seq(0, 0, 0, 0.5, 0.5);
        const picks = Array.from({ length: 5 }, () => deck.next(random));
        for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1]);
    });

    it('a single line repeats; no lines and no fallback give an empty string; random() = 1 stays in range', () => {
        const one = new AphorismDeck(['only']);
        expect([one.next(Math.random), one.next(Math.random)]).toEqual(['only', 'only']);
        expect(new AphorismDeck([]).next(Math.random)).toBe('');
        const deck = new AphorismDeck(['a', 'b']);
        expect(['a', 'b']).toContain(deck.next(() => 1));
    });
});
