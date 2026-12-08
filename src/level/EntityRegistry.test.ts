import { describe, expect, it } from 'vitest';
import { EntityType } from '../entities/types';
import type { Point } from '../utils/types';
import { EntityRegistry } from './EntityRegistry';

interface Fake { readonly type: EntityType; readonly name: string; pos: Point | null }

const fake = (type: EntityType, name: string, x = 0, y = 0): Fake => ({ type, name, pos: { x, y } });
const names = (list: readonly Fake[]) => list.map(e => e.name);
const makeRegistry = () => new EntityRegistry<Fake>(e => e.pos);

describe('EntityRegistry', () => {
    it('keeps insertion order overall and per type', () => {
        const reg = makeRegistry();
        const [t1, s1, t2, p] = [
            fake(EntityType.Torch, 't1'), fake(EntityType.Sentry, 's1'),
            fake(EntityType.Torch, 't2'), fake(EntityType.Player, 'p'),
        ];
        for (const e of [t1, s1, t2, p]) reg.add(e);

        expect(names(reg.all())).toEqual(['t1', 's1', 't2', 'p']);
        expect(names(reg.ofType(EntityType.Torch))).toEqual(['t1', 't2']);
        expect(names(reg.ofType(EntityType.Gate))).toEqual([]);
        expect(reg.count()).toBe(4);
        expect(reg.count(EntityType.Torch)).toBe(2);
        expect(reg.count(EntityType.Gate)).toBe(0);
    });

    it('add is idempotent', () => {
        const reg = makeRegistry();
        const t = fake(EntityType.Torch, 't');
        reg.add(t);
        reg.add(t);
        expect(reg.count()).toBe(1);
        expect(reg.count(EntityType.Torch)).toBe(1);
    });

    it('remove is stable and idempotent; has follows membership', () => {
        const reg = makeRegistry();
        const [a, b, c] = [fake(EntityType.Gate, 'a'), fake(EntityType.Gate, 'b'), fake(EntityType.Gate, 'c')];
        for (const e of [a, b, c]) reg.add(e);

        expect(reg.has(b)).toBe(true);
        expect(reg.remove(b)).toBe(true);
        expect(reg.has(b)).toBe(false);
        expect(reg.remove(b)).toBe(false);
        expect(names(reg.all())).toEqual(['a', 'c']);
        expect(names(reg.ofType(EntityType.Gate))).toEqual(['a', 'c']);
        expect(reg.has(fake(EntityType.Gate, 'stranger'))).toBe(false);
    });

    it('all() / ofType() return live storage (no copy per call)', () => {
        const reg = makeRegistry();
        reg.add(fake(EntityType.Torch, 't'));
        expect(reg.all()).toBe(reg.all());
        expect(reg.ofType(EntityType.Torch)).toBe(reg.ofType(EntityType.Torch));
    });

    it('near() filters by inclusive radius and optional type, reusing the out array', () => {
        const reg = makeRegistry();
        reg.add(fake(EntityType.Torch, 'origin', 0, 0));
        reg.add(fake(EntityType.Sentry, 'edge', 3, 4)); // exactly 5 away
        reg.add(fake(EntityType.Torch, 'far', 10, 0));
        reg.add({ type: EntityType.Switch, name: 'noPos', pos: null });

        const out: Fake[] = [fake(EntityType.Exit, 'stale')];
        const result = reg.near({ x: 0, y: 0 }, 5, out);
        expect(result).toBe(out);
        expect(names(out)).toEqual(['origin', 'edge']);

        reg.near({ x: 0, y: 0 }, 5, out, EntityType.Torch);
        expect(names(out)).toEqual(['origin']);

        reg.near({ x: 0, y: 0 }, 4.99, out, EntityType.Sentry);
        expect(names(out)).toEqual([]);

        reg.near({ x: 9, y: 0 }, 1, out);
        expect(names(out)).toEqual(['far']);
    });

    it('clear() empties every index', () => {
        const reg = makeRegistry();
        const t = fake(EntityType.Torch, 't');
        reg.add(t);
        reg.add(fake(EntityType.Player, 'p'));
        reg.clear();
        expect(reg.count()).toBe(0);
        expect(reg.count(EntityType.Torch)).toBe(0);
        expect(reg.has(t)).toBe(false);
        expect(reg.near({ x: 0, y: 0 }, 100, [])).toEqual([]);
    });

    it('has a bucket for every EntityType', () => {
        const reg = makeRegistry();
        for (const type of Object.values(EntityType)) expect(reg.ofType(type)).toEqual([]);
    });
});
