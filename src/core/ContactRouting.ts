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

/**
 * When a handler's contact counts (BUG-8: physics keeps stepping through `deathPending`, `covering` and `revealing`):
 * - `always`: the handler or its callee decides (the exit: `GameFlow.requestExit()`), or it is visual only.
 * - `gameplay`: normal play only (`GameFlow.acceptsGameplayEvents()`): nothing stings or bumps behind a transition card.
 * - `pickups`: normal play and the new cave fading in (`GameFlow.acceptsPickups()`): a begin-contact refused while the
 *   new cave fades in would not fire again until the bodies separate, so the new cave's touches count; the old cave
 *   behind the cover never does.
 */
export type ContactGate = 'always' | 'gameplay' | 'pickups';

export const CONTACT_GATES = {
    exitReached: 'always', // GameFlow.requestExit() accepts it in `playing` only
    sentryHitWall: 'always', // Sentry Echoes pings: visual only, hidden behind the cover
    playerHitWall: 'gameplay', // bump SFX: never through the light-out silence
    stalkerTouch: 'gameplay',
    sentryPickup: 'pickups',
    torchPickup: 'pickups',
    switchPressed: 'pickups',
} as const satisfies { readonly [K in ContactHandlerName]: ContactGate };

/** The flow queries a gate reads (`GameFlow` implements both). */
export interface ContactPhase {
    acceptsGameplayEvents(): boolean;
    acceptsPickups(): boolean;
}

/** True when a contact behind `gate` counts in the flow's current phase. */
export function contactGateOpen(gate: ContactGate, flow: ContactPhase): boolean {
    switch (gate) {
        case 'always': return true;
        case 'gameplay': return flow.acceptsGameplayEvents();
        case 'pickups': return flow.acceptsPickups();
    }
}

/** A body's contact list as Planck links it (`Body.getContactList()`), reduced to what `touchingTypes` reads. */
export interface ContactEdgeLike {
    readonly contact: { isTouching(): boolean };
    readonly other: { getUserData(): unknown } | null | undefined;
    readonly next: ContactEdgeLike | null | undefined;
}

/**
 * Calls `visit` with the userData of every body currently touching (manifold points, not only AABB overlap) along a
 * contact list. For the per-step re-check of contacts whose begin-contact does not fire again while the bodies stay
 * pressed together (BUG-9). Call it between physics steps, never inside one.
 */
export function forEachTouching<T extends { type: BodyType }>(first: ContactEdgeLike | null | undefined, visit: (data: T) => void): void {
    for (let edge = first; edge; edge = edge.next) {
        if (!edge.contact.isTouching()) continue;
        const data = edge.other?.getUserData() as T | null | undefined;
        if (data) visit(data);
    }
}
