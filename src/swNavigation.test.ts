import { describe, expect, it } from 'vitest';
import { servesGameShell } from './swNavigation';

describe('servesGameShell', () => {
    it('serves the game for the root and cave links', () => {
        expect(servesGameShell('/')).toBe(true);
        expect(servesGameShell('/?seed=abc&depth=4')).toBe(true);
        expect(servesGameShell('/?debug')).toBe(true);
    });

    it('leaves other pages alone, with or without a query', () => {
        expect(servesGameShell('/playtest.html')).toBe(false);
        expect(servesGameShell('/playtest.html?t=ac2b67a4-dc28-4f54-8ecd-e3780d5d81de')).toBe(false);
        expect(servesGameShell('/entities.html?x=1')).toBe(false);
        expect(servesGameShell('/particles.html')).toBe(false);
    });

    it('does not read a dot in the query as a file', () => {
        expect(servesGameShell('/?seed=a.b')).toBe(true);
    });
});
