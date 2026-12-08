import { describe, expect, it } from 'vitest';
import { BodyType } from '../entities/types';
import { collidablePairs } from '../testing/collisionMasks';
import { CONTACT_RULES, buildContactTable, routeContact } from './ContactRouting';

const key = (a: BodyType, b: BodyType) => (a <= b ? `${a}|${b}` : `${b}|${a}`);

describe('contact rules vs collision masks', () => {
    const pairs = collidablePairs();

    it('finds collidable pairs (guards against a silently empty parse)', () => {
        expect(pairs.size).toBeGreaterThanOrEqual(CONTACT_RULES.length);
        expect(pairs.has(key(BodyType.Player, BodyType.Edges))).toBe(true);
    });

    it('every pair the masks let touch has a handler or an explicit "ignore"', () => {
        const ruled = new Set(CONTACT_RULES.map(([a, b]) => key(a, b)));
        const missing = [...pairs.keys()].filter(k => !ruled.has(k));
        expect(missing, 'add a CONTACT_RULES row (handler or "ignore") for each').toEqual([]);
    });

    it('every rule names a pair the masks let touch (no dead rules)', () => {
        const dead = CONTACT_RULES.filter(([a, b]) => !pairs.has(key(a, b))).map(([a, b]) => key(a, b));
        expect(dead).toEqual([]);
    });

    it('no pair is listed twice, in either order', () => {
        const keys = CONTACT_RULES.map(([a, b]) => key(a, b));
        expect(new Set(keys).size).toBe(keys.length);
        expect(() => buildContactTable([
            [BodyType.Player, BodyType.Torch, 'torchPickup'],
            [BodyType.Torch, BodyType.Player, 'ignore'],
        ])).toThrow(/Duplicate/);
    });
});

describe('routeContact', () => {
    const table = buildContactTable();

    it('routes both body orders to the same handler, flagging the reversed one', () => {
        for (const [a, b, handler] of CONTACT_RULES) {
            expect(routeContact(table, a, b)).toEqual({ handler, swapped: false });
            if (a !== b) expect(routeContact(table, b, a)).toEqual({ handler, swapped: true });
        }
        expect(routeContact(table, BodyType.Exit, BodyType.Player)).toEqual({ handler: 'exitReached', swapped: true });
    });

    it('returns null for pairs no rule covers', () => {
        expect(routeContact(table, BodyType.Torch, BodyType.Sentry)).toBeNull();
        expect(routeContact(table, BodyType.Edges, BodyType.Edges)).toBeNull();
        expect(routeContact(table, BodyType.Player, BodyType.Player)).toBeNull();
    });

    it('returns the precomputed route object (no allocation per contact)', () => {
        const first = routeContact(table, BodyType.Sentry, BodyType.Edges);
        expect(routeContact(table, BodyType.Sentry, BodyType.Edges)).toBe(first);
        expect(routeContact(table, BodyType.Edges, BodyType.Sentry)).toBe(routeContact(table, BodyType.Edges, BodyType.Sentry));
    });
});
