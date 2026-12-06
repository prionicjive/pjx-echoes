/**
 * Which handler a physics begin-contact goes to, by body-type pair (pure: no PIXI / Planck).
 *
 * `CONTACT_RULES` is the single list of pairs: each names a `CollisionDispatcher` handler or `'ignore'`
 * (the solver alone deals with it). `src/core/ContactRouting.test.ts` checks it against the collision
 * masks in `EntitiesConfig`: every pair that can touch has a rule, and every rule can fire.
 *
 * @module ContactRouting
 */
import { BodyType } from '../entities/types';

export const CONTACT_RULES = [
    [BodyType.Player, BodyType.Exit, 'exitReached'],
    [BodyType.Player, BodyType.Edges, 'playerHitWall'],
    [BodyType.Sentry, BodyType.Edges, 'sentryHitWall'],
    [BodyType.Player, BodyType.Sentry, 'sentryPickup'],
    [BodyType.Player, BodyType.Torch, 'torchPickup'],
    [BodyType.Player, BodyType.Anti, 'antiPickup'],
    [BodyType.Player, BodyType.Switch, 'switchPressed'],
    [BodyType.Player, BodyType.Stalker, 'stalkerTouch'],
    [BodyType.Player, BodyType.Gate, 'ignore'], // solid wall tile: the solver handles it
    [BodyType.Sentry, BodyType.Gate, 'ignore'],
    [BodyType.Sentry, BodyType.Sentry, 'ignore'], // elastic bounce only
    [BodyType.Stalker, BodyType.Edges, 'ignore'],
    [BodyType.Stalker, BodyType.Gate, 'ignore'], // the nav grid already routes round closed gates
    [BodyType.Stalker, BodyType.Stalker, 'ignore'],
] as const satisfies readonly (readonly [BodyType, BodyType, string])[];

type ContactRule = (typeof CONTACT_RULES)[number];

/** Handler names the dispatcher must implement (every rule target except `'ignore'`). */
export type ContactHandlerName = Exclude<ContactRule[2], 'ignore'>;

/**
 * Where a contact goes. `swapped` is true when the contact's bodies arrive in the opposite order to the
 * rule, so the dispatcher can pass them on in rule order (e.g. the player always first).
 */
export interface ContactRoute {
    readonly handler: ContactHandlerName | 'ignore';
    readonly swapped: boolean;
}

export type ContactTable = ReadonlyMap<BodyType, ReadonlyMap<BodyType, ContactRoute>>;

/** Precomputes both orders of every rule. Throws on a pair listed twice (in either order). */
export function buildContactTable(
    rules: readonly (readonly [BodyType, BodyType, ContactHandlerName | 'ignore'])[] = CONTACT_RULES
): ContactTable {
    const table = new Map<BodyType, Map<BodyType, ContactRoute>>();
    const set = (a: BodyType, b: BodyType, route: ContactRoute) => {
        let row = table.get(a);
        if (!row) table.set(a, row = new Map());
        row.set(b, route);
    };
    for (const [first, second, handler] of rules) {
        if (table.get(first)?.has(second)) throw new Error(`Duplicate contact rule for ${first} / ${second}`);
        set(first, second, { handler, swapped: false });
        if (first !== second) set(second, first, { handler, swapped: true });
    }
    return table;
}

/** The route for a contact between bodies of type `a` and `b`, or null when no rule covers the pair. Allocation-free. */
export function routeContact(table: ContactTable, a: BodyType, b: BodyType): ContactRoute | null {
    return table.get(a)?.get(b) ?? null;
}
