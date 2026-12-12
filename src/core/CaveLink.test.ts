import { describe, expect, it } from 'vitest';
import { buildCaveLink, parseCaveLink, parseDepthParam } from './CaveLink';

describe('buildCaveLink', () => {
    it('keeps the page address and replaces the query with the seed and depth', () => {
        expect(buildCaveLink('https://pjx-echoes.vercel.app/', { seed: 'k3x9', depth: 4 }))
            .toBe('https://pjx-echoes.vercel.app/?seed=k3x9&depth=4');
    });

    it('drops ?debug, other params and the fragment', () => {
        expect(buildCaveLink('http://localhost:5173/index.html?debug&depth=9&seed=old#x', { seed: 'abc', depth: 2 }))
            .toBe('http://localhost:5173/index.html?seed=abc&depth=2');
    });

    it('escapes seeds with URL-unsafe characters', () => {
        const link = buildCaveLink('https://example.test/', { seed: 'a b&c=d?é', depth: 1 });
        expect(parseCaveLink(new URL(link).search)).toEqual({ seed: 'a b&c=d?é', depth: 1 });
    });

    it.each([
        [{ seed: '', depth: 3 }],
        [{ seed: 'abc', depth: 0 }],
        [{ seed: 'abc', depth: 2.5 }],
        [{ seed: 'abc', depth: 1000 }],
    ])('refuses %j', cave => {
        expect(() => buildCaveLink('https://example.test/', cave)).toThrow();
    });
});

describe('parseCaveLink', () => {
    it.each([
        ['?seed=abc&depth=4', { seed: 'abc', depth: 4 }],
        ['?depth=12&seed=abc', { seed: 'abc', depth: 12 }],
        ['?seed=abc', { seed: 'abc', depth: null }],
        ['?seed=abc&depth=0', { seed: 'abc', depth: null }],
        ['?seed=abc&depth=x', { seed: 'abc', depth: null }],
        ['?depth=4', { seed: null, depth: null }],
        ['?seed=&depth=4', { seed: null, depth: null }],
        ['', { seed: null, depth: null }],
    ])('%j → %j', (search, expected) => {
        expect(parseCaveLink(search)).toEqual(expected);
    });

    it('round-trips every depth a link can carry', () => {
        for (const depth of [1, 2, 9, 57, 999]) {
            expect(parseCaveLink(new URL(buildCaveLink('https://e.test/', { seed: 's', depth })).search).depth).toBe(depth);
        }
    });
});

describe('parseDepthParam', () => {
    it.each(['', '?depth=', '?depth=0', '?depth=-1', '?depth=2.5', '?depth=1e3', '?depth=abc', '?depth=1000', '?depth= 4'])(
        '%j is not a depth', search => {
            expect(parseDepthParam(search)).toBeNull();
        });
});
