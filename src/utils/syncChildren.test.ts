import { describe, expect, it } from 'vitest';
import { syncChildren, type ChildList } from './syncChildren';

function fakeContainer(initial: string[] = []) {
    let children = [...initial];
    let rebuilds = 0;
    const container: ChildList<string> = {
        get children() { return children; },
        removeChildren: () => { children = []; rebuilds++; },
        addChild: (...added: string[]) => { children.push(...added); },
    };
    return { container, rebuilds: () => rebuilds };
}

describe('syncChildren', () => {
    it('leaves an unchanged child list alone (no per-frame rebuild)', () => {
        const fake = fakeContainer(['group', 'mask', 'eraser', 'player', 'playerMask']);
        for (let frame = 0; frame < 10; frame++) {
            expect(syncChildren(fake.container, ['group', 'mask', 'eraser', 'player', 'playerMask'])).toBe(false);
        }
        expect(fake.rebuilds()).toBe(0);
    });

    it('rebuilds when a child joins, leaves or moves', () => {
        const fake = fakeContainer(['a', 'b']);
        expect(syncChildren(fake.container, ['a', 'b', 'c'])).toBe(true);
        expect(fake.container.children).toEqual(['a', 'b', 'c']);
        expect(syncChildren(fake.container, ['a', 'c'])).toBe(true);
        expect(syncChildren(fake.container, ['c', 'a'])).toBe(true);
        expect(fake.container.children).toEqual(['c', 'a']);
        expect(fake.rebuilds()).toBe(3);
    });

    it('empties the container when nothing is wanted, then stays quiet', () => {
        const fake = fakeContainer(['a']);
        expect(syncChildren(fake.container, [])).toBe(true);
        expect(fake.container.children).toEqual([]);
        expect(syncChildren(fake.container, [])).toBe(false);
    });

    it('notices a child removed behind its back (a destroyed light)', () => {
        const fake = fakeContainer(['a', 'b']);
        (fake.container.children as string[]).pop();
        expect(syncChildren(fake.container, ['a', 'b'])).toBe(true);
        expect(fake.container.children).toEqual(['a', 'b']);
    });
});
