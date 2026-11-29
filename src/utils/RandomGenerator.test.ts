import { describe, expect, it } from 'vitest';
import { RandomGenerator } from './RandomGenerator';

const take = (r: RandomGenerator, n: number) => Array.from({ length: n }, () => r.random());

describe('RandomGenerator', () => {
    it('same seed gives the same sequence; different seeds differ', () => {
        expect(take(new RandomGenerator('x'), 10)).toEqual(take(new RandomGenerator('x'), 10));
        expect(take(new RandomGenerator('x'), 10)).not.toEqual(take(new RandomGenerator('y'), 10));
    });
    it('numeric seeds are stringified', () => {
        expect(new RandomGenerator(42).seed).toBe('42');
        expect(take(new RandomGenerator(42), 5)).toEqual(take(new RandomGenerator('42'), 5));
    });
    it('generates a seed when none is given', () => {
        expect(new RandomGenerator().seed.length).toBeGreaterThan(0);
    });
    it('random() is in [0, 1)', () => {
        for (const v of take(new RandomGenerator('r'), 500)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
    });
    it('nextInt and int respect their bounds', () => {
        const r = new RandomGenerator('ints');
        const seen = new Set<number>();
        for (let i = 0; i < 500; i++) {
            const n = r.nextInt(5);
            expect(n).toBeGreaterThanOrEqual(0); expect(n).toBeLessThan(5);
            const m = r.int(3, 6);
            expect(m).toBeGreaterThanOrEqual(3); expect(m).toBeLessThanOrEqual(6);
            seen.add(m);
        }
        expect(seen).toEqual(new Set([3, 4, 5, 6]));
    });
    it('choice picks from the array and throws on empty', () => {
        const r = new RandomGenerator('c');
        for (let i = 0; i < 50; i++) expect(['a', 'b', 'c']).toContain(r.choice(['a', 'b', 'c']));
        expect(() => r.choice([])).toThrow();
    });
    it('chance(0) never, chance(1) always', () => {
        const r = new RandomGenerator('p');
        for (let i = 0; i < 100; i++) { expect(r.chance(0)).toBe(false); expect(r.chance(1)).toBe(true); }
    });
    it('shuffle is a deterministic in-place permutation', () => {
        const a = Array.from({ length: 20 }, (_, i) => i);
        const b = new RandomGenerator('s').shuffle([...a]);
        expect([...b].sort((x, y) => x - y)).toEqual(a);
        expect(new RandomGenerator('s').shuffle([...a])).toEqual(b);
        const same = [...a];
        expect(new RandomGenerator('s').shuffle(same)).toBe(same);
    });
});
