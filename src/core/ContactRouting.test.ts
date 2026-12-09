import { describe, expect, it } from 'vitest';
import { BodyType } from '../entities/types';
import { collidablePairs } from '../testing/collisionMasks';
import {
    CONTACT_GATES, CONTACT_RULES, buildContactTable, contactGateOpen, forEachTouching, routeContact,
    type ContactEdgeLike, type ContactHandlerName,
} from './ContactRouting';
import { GameFlow, type FlowPhase } from './GameFlow';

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

/** A real GameFlow driven into each phase. */
function flowIn(phase: FlowPhase): GameFlow {
    const flow = new GameFlow({ practiceRoomCount: 0 });
    const steps: Record<FlowPhase, (f: GameFlow) => void> = {
        boot: () => {},
        playing: f => f.startPlay(),
        menu: f => { f.startPlay(); f.pauseForMenu(); },
        exitPending: f => { f.startPlay(); f.requestExit(); },
        deathPending: f => { f.startPlay(); f.requestDeath(null); },
        covering: f => { f.startPlay(); f.requestDeath(null); f.beginTransition(); },
        covered: f => { f.startPlay(); f.requestDeath(null); f.beginTransition(); f.coverComplete(); },
        revealing: f => { f.startPlay(); f.requestExit(); f.beginTransition(); f.coverComplete(); f.takeSwap(); },
    };
    steps[phase](flow);
    expect(flow.phase).toBe(phase);
    return flow;
}

describe('contact phase gates (BUG-8)', () => {
    const phases: FlowPhase[] = ['boot', 'playing', 'exitPending', 'deathPending', 'covering', 'covered', 'revealing', 'menu'];
    const open = (phase: FlowPhase) => {
        const flow = flowIn(phase);
        return (Object.keys(CONTACT_GATES) as ContactHandlerName[]).filter(h => contactGateOpen(CONTACT_GATES[h], flow)).sort();
    };

    it('every handler has a gate', () => {
        const handlers = new Set(CONTACT_RULES.map(r => r[2]).filter(h => h !== 'ignore'));
        expect(new Set(Object.keys(CONTACT_GATES))).toEqual(handlers);
    });

    it('which handlers count in each phase', () => {
        const all = ['exitReached', 'playerHitWall', 'sentryHitWall', 'sentryPickup', 'stalkerTouch', 'switchPressed', 'torchPickup'];
        const behindCover = ['exitReached', 'sentryHitWall'];
        expect(Object.fromEntries(phases.map(p => [p, open(p)]))).toEqual({
            boot: behindCover,
            playing: all,
            exitPending: behindCover,
            deathPending: behindCover,
            covering: behindCover,
            covered: behindCover,
            // The new cave fading in: its pickups and switches count (begin-contact would not fire again); no stings or bumps
            revealing: ['exitReached', 'sentryHitWall', 'sentryPickup', 'switchPressed', 'torchPickup'],
            menu: behindCover,
        });
    });
});

describe('forEachTouching (BUG-9 re-check)', () => {
    const edge = (type: BodyType, touching: boolean, next: ContactEdgeLike | null = null): ContactEdgeLike => ({
        contact: { isTouching: () => touching },
        other: { getUserData: () => ({ type }) },
        next,
    });

    it('visits only bodies whose contact is touching, in list order', () => {
        const list = edge(BodyType.Stalker, true, edge(BodyType.Edges, false, edge(BodyType.Torch, true)));
        const seen: BodyType[] = [];
        forEachTouching<{ type: BodyType }>(list, d => seen.push(d.type));
        expect(seen).toEqual([BodyType.Stalker, BodyType.Torch]);
    });

    it('skips bodies without userData and handles an empty list', () => {
        const bare: ContactEdgeLike = { contact: { isTouching: () => true }, other: { getUserData: () => null }, next: null };
        const seen: unknown[] = [];
        forEachTouching(bare, d => seen.push(d));
        forEachTouching(null, d => seen.push(d));
        expect(seen).toEqual([]);
    });
});
