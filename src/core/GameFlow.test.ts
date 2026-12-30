import { describe, it, expect } from 'vitest';
import { GameFlow, FlowPhase, type CaveKey } from './GameFlow';

const ROOMS = 3;

function makeFlow(seedOverride: string | null = null) {
    const flow = new GameFlow({ tutorialRoomCount: ROOMS, seedOverride });
    const locks: boolean[] = [];
    flow.onInputLockChanged(l => locks.push(l));
    return { flow, locks };
}

/** Drives a fresh flow into the requested phase through legal transitions only. */
function flowIn(phase: FlowPhase) {
    const made = makeFlow();
    const { flow } = made;
    const path: Record<FlowPhase, (() => unknown)[]> = {
        boot: [],
        playing: [() => flow.startPlay()],
        menu: [() => flow.startPlay(), () => flow.pauseForMenu()],
        exitPending: [() => flow.startPlay(), () => flow.requestExit()],
        deathPending: [() => flow.startPlay(), () => flow.requestDeath(null)],
        covering: [() => flow.startPlay(), () => flow.requestExit(), () => flow.beginTransition()],
        covered: [() => flow.startPlay(), () => flow.requestExit(), () => flow.beginTransition(), () => flow.coverComplete()],
        revealing: [() => flow.startPlay(), () => flow.requestExit(), () => flow.beginTransition(), () => flow.coverComplete(), () => flow.takeSwap()],
    };
    for (const step of path[phase]) step();
    expect(flow.phase).toBe(phase);
    made.locks.length = 0;
    return made;
}

/** Runs one full exit transition from playing back to playing; returns the swap descriptor. */
function runExit(flow: GameFlow) {
    expect(flow.requestExit()).toBe(true);
    expect(flow.beginTransition()).toBe(true);
    expect(flow.coverComplete()).toBe(true);
    const next = flow.takeSwap();
    expect(flow.revealComplete()).toBe(true);
    return next;
}

/** Runs one full light-out restart from playing back to playing; returns the swap descriptor. */
function runDeath(flow: GameFlow, cave: CaveKey | null) {
    expect(flow.requestDeath(cave)).toBe(true);
    expect(flow.beginTransition()).toBe(true);
    expect(flow.coverComplete()).toBe(true);
    const next = flow.takeSwap();
    expect(flow.revealComplete()).toBe(true);
    return next;
}

const ALL_PHASES: FlowPhase[] = ['boot', 'playing', 'exitPending', 'deathPending', 'covering', 'covered', 'revealing', 'menu'];

describe('GameFlow: initial state', () => {
    it('boots locked with physics held, in procedural play', () => {
        const { flow, locks } = makeFlow();
        expect(flow.phase).toBe('boot');
        expect(flow.isInputLocked()).toBe(true);
        expect(flow.isPhysicsHeld()).toBe(true);
        expect(flow.acceptsGameplayEvents()).toBe(false);
        expect(flow.tutorialIndex).toBeNull();
        expect(flow.tutorialProgress()).toBeNull();
        expect(flow.sentryProgress()).toEqual({ collected: 0, target: 0 });
        expect(locks).toEqual([]); // no notification on construction
    });

    it('rejects an invalid tutorial room count', () => {
        expect(() => new GameFlow({ tutorialRoomCount: -1 })).toThrow();
        expect(() => new GameFlow({ tutorialRoomCount: 1.5 })).toThrow();
    });
});

describe('GameFlow: phase properties', () => {
    const expected: Record<FlowPhase, { locked: boolean; held: boolean }> = {
        boot: { locked: true, held: true },
        playing: { locked: false, held: false },
        exitPending: { locked: true, held: false },
        deathPending: { locked: true, held: false },
        covering: { locked: true, held: false },
        covered: { locked: true, held: false },
        revealing: { locked: true, held: false },
        menu: { locked: true, held: true },
    };
    for (const phase of ALL_PHASES) {
        it(`${phase}: locked=${expected[phase].locked}, physicsHeld=${expected[phase].held}`, () => {
            const { flow } = flowIn(phase);
            expect(flow.isInputLocked()).toBe(expected[phase].locked);
            expect(flow.isPhysicsHeld()).toBe(expected[phase].held);
            expect(flow.acceptsGameplayEvents()).toBe(phase === 'playing');
            expect(flow.acceptsPickups()).toBe(phase === 'playing' || phase === 'revealing');
        });
    }
});

describe('GameFlow: transition table', () => {
    // [method, phases it is accepted from, resulting phase]
    const table: [string, (f: GameFlow) => boolean, FlowPhase[], FlowPhase][] = [
        ['startPlay', f => f.startPlay(), ['boot', 'menu'], 'playing'],
        ['pauseForMenu', f => f.pauseForMenu(), ['playing'], 'menu'],
        ['requestExit', f => f.requestExit(), ['playing'], 'exitPending'],
        ['requestDeath', f => f.requestDeath(null), ['playing'], 'deathPending'],
        ['beginTransition', f => f.beginTransition(), ['exitPending', 'deathPending'], 'covering'],
        ['coverComplete', f => f.coverComplete(), ['covering'], 'covered'],
        ['takeSwap', f => f.takeSwap() !== null, ['covered'], 'revealing'],
        ['revealComplete', f => f.revealComplete(), ['revealing'], 'playing'],
    ];

    for (const [name, call, accepted, result] of table) {
        for (const from of ALL_PHASES) {
            const ok = accepted.includes(from);
            it(`${name} from ${from} is ${ok ? `accepted -> ${result}` : 'refused (no change)'}`, () => {
                const { flow } = flowIn(from);
                const tutorialBefore = flow.tutorialIndex;
                expect(call(flow)).toBe(ok);
                expect(flow.phase).toBe(ok ? result : from);
                if (!ok) expect(flow.tutorialIndex).toBe(tutorialBefore);
            });
        }
    }
});

describe('GameFlow: input-lock notifications', () => {
    it('fires only on actual lock changes through a full session', () => {
        const { flow, locks } = makeFlow();
        flow.startPlay();             // boot -> playing: unlock
        flow.pauseForMenu();          // -> menu: lock
        flow.startPlay();             // resume: unlock
        flow.requestExit();           // -> exitPending: lock
        flow.beginTransition();   // still locked: no event
        flow.coverComplete();         // still locked: no event
        flow.takeSwap();              // still locked: no event
        flow.revealComplete();        // unlock
        expect(locks).toEqual([false, true, false, true, false]);
    });

    it('a light-out restart locks once and unlocks on the reveal', () => {
        const { flow, locks } = makeFlow();
        flow.startPlay();
        runDeath(flow, null);
        expect(locks).toEqual([false, true, false]);
    });

    it('does not fire on refused transitions', () => {
        const { flow, locks } = flowIn('covering');
        flow.pauseForMenu();
        flow.requestExit();
        flow.requestDeath({ seed: 'x', depth: 2 });
        flow.startPlay();
        flow.revealComplete();
        expect(locks).toEqual([]);
    });

    it('can be unsubscribed with null', () => {
        const { flow, locks } = makeFlow();
        flow.onInputLockChanged(null);
        flow.startPlay();
        expect(locks).toEqual([]);
    });
});

describe('GameFlow: exits', () => {
    it('accepts exactly one exit per level (repeat contacts in the same step are ignored)', () => {
        const { flow } = flowIn('playing');
        expect(flow.requestExit()).toBe(true);
        expect(flow.requestExit()).toBe(false);
        expect(flow.requestExit()).toBe(false);
        expect(flow.phase).toBe('exitPending');
    });

    it('ignores exits behind the intro, in the menu and during every transition phase', () => {
        for (const phase of ['boot', 'menu', 'exitPending', 'covering', 'covered', 'revealing'] as FlowPhase[]) {
            const { flow } = flowIn(phase);
            expect(flow.requestExit()).toBe(false);
            expect(flow.phase).toBe(phase);
        }
    });

    it('refuses the menu while an exit is pending, covering, covered or revealing', () => {
        for (const phase of ['exitPending', 'covering', 'covered', 'revealing'] as FlowPhase[]) {
            const { flow } = flowIn(phase);
            expect(flow.pauseForMenu()).toBe(false);
            expect(flow.phase).toBe(phase);
        }
    });

    it('takeSwap returns null and changes nothing outside covered', () => {
        const { flow } = flowIn('covering');
        expect(flow.takeSwap()).toBeNull();
        expect(flow.phase).toBe('covering');
    });

    it('procedural play stays procedural across transitions', () => {
        const { flow } = flowIn('playing');
        expect(flow.nextLevel()).toEqual({ kind: 'depth', handoff: false });
        expect(runExit(flow)).toEqual({ kind: 'depth', handoff: false });
        expect(runExit(flow)).toEqual({ kind: 'depth', handoff: false });
        expect(flow.tutorialIndex).toBeNull();
    });
});

describe('GameFlow: tutorial progression', () => {
    it('Room 1 -> 2 -> 3 -> hand-off to procedural play', () => {
        const { flow } = makeFlow();
        expect(flow.startTutorial()).toBe(true);
        expect(flow.tutorialProgress()).toEqual({ index: 0, total: ROOMS });
        expect(flow.currentLevel()).toEqual({ kind: 'tutorial', index: 0 });
        flow.startPlay();

        expect(flow.nextLevel()).toEqual({ kind: 'tutorial', index: 1 });
        expect(runExit(flow)).toEqual({ kind: 'tutorial', index: 1 });
        expect(flow.tutorialProgress()).toEqual({ index: 1, total: ROOMS });

        expect(runExit(flow)).toEqual({ kind: 'tutorial', index: 2 });
        expect(flow.tutorialProgress()).toEqual({ index: 2, total: ROOMS });

        expect(flow.nextLevel()).toEqual({ kind: 'depth', handoff: true });
        expect(runExit(flow)).toEqual({ kind: 'depth', handoff: true });
        expect(flow.tutorialProgress()).toBeNull();
        expect(flow.currentLevel()).toEqual({ kind: 'depth', handoff: false });

        expect(runExit(flow)).toEqual({ kind: 'depth', handoff: false });
    });

    it('tutorial index only advances at the swap, not when the exit is requested', () => {
        const { flow } = makeFlow();
        flow.startTutorial();
        flow.startPlay();
        flow.requestExit();
        flow.beginTransition();
        flow.coverComplete();
        expect(flow.tutorialIndex).toBe(0);
        flow.takeSwap();
        expect(flow.tutorialIndex).toBe(1);
    });

    it('leaveTutorial from the menu returns to procedural play; resume keeps the room otherwise', () => {
        const { flow } = makeFlow();
        flow.startTutorial();
        flow.startPlay();
        runExit(flow); // Room 2
        flow.pauseForMenu();
        expect(flow.tutorialProgress()).toEqual({ index: 1, total: ROOMS });

        expect(flow.leaveTutorial()).toBe(true);
        expect(flow.tutorialIndex).toBeNull();
        expect(flow.leaveTutorial()).toBe(false); // already procedural
        expect(flow.startPlay()).toBe(true);
    });

    it('startTutorial / leaveTutorial are refused outside the intro (boot / menu)', () => {
        for (const phase of ['playing', 'exitPending', 'covering', 'covered', 'revealing'] as FlowPhase[]) {
            const { flow } = flowIn(phase);
            expect(flow.startTutorial()).toBe(false);
            expect(flow.tutorialIndex).toBeNull();
        }
        const { flow } = makeFlow();
        flow.startTutorial();
        flow.startPlay();
        expect(flow.leaveTutorial()).toBe(false);
        expect(flow.tutorialIndex).toBe(0);
    });

    it('startTutorial is accepted from the menu and restarts at Room 1', () => {
        const { flow } = flowIn('menu');
        expect(flow.startTutorial()).toBe(true);
        expect(flow.tutorialIndex).toBe(0);
    });

    it('startTutorial is refused when there are no tutorial rooms', () => {
        const flow = new GameFlow({ tutorialRoomCount: 0 });
        expect(flow.startTutorial()).toBe(false);
        expect(flow.nextLevel()).toEqual({ kind: 'depth', handoff: false });
    });

    it('a single-room tutorial hands off straight after Room 1', () => {
        const flow = new GameFlow({ tutorialRoomCount: 1 });
        flow.startTutorial();
        flow.startPlay();
        expect(flow.nextLevel()).toEqual({ kind: 'depth', handoff: true });
        expect(runExit(flow)).toEqual({ kind: 'depth', handoff: true });
        expect(flow.tutorialIndex).toBeNull();
    });

    it('does not change lock state', () => {
        const { flow, locks } = makeFlow();
        flow.startTutorial();
        flow.leaveTutorial();
        expect(locks).toEqual([]);
        expect(flow.phase).toBe('boot');
    });
});

describe('GameFlow: Sentry progress', () => {
    it('counts pickups during play and completes exactly once', () => {
        const { flow } = flowIn('playing');
        flow.beginCave(3);
        expect(flow.recordSentryPickup()).toBe('counted');
        expect(flow.recordSentryPickup()).toBe('counted');
        expect(flow.recordSentryPickup()).toBe('completed');
        expect(flow.recordSentryPickup()).toBe('ignored');
        expect(flow.sentryProgress()).toEqual({ collected: 3, target: 3 });
    });

    it('a target of 1 completes on the first pickup', () => {
        const { flow } = flowIn('playing');
        flow.beginCave(1);
        expect(flow.recordSentryPickup()).toBe('completed');
    });

    it('a target of 0 ignores every pickup (no reveal)', () => {
        const { flow } = flowIn('playing');
        flow.beginCave(0);
        expect(flow.recordSentryPickup()).toBe('ignored');
        expect(flow.sentryProgress()).toEqual({ collected: 0, target: 0 });
    });

    it('counts a pickup while the new cave fades in (revealing): physics steps there, so the Sentry is gone', () => {
        const { flow } = flowIn('covered');
        flow.takeSwap();
        expect(flow.phase).toBe('revealing');
        flow.beginCave(2); // the lifecycle session step, run by the swap
        expect(flow.recordSentryPickup()).toBe('counted');
        expect(flow.recordSentryPickup()).toBe('completed');
        expect(flow.revealComplete()).toBe(true);
        expect(flow.sentryProgress()).toEqual({ collected: 2, target: 2 });
    });

    it('ignores a pickup in the old cave behind the cover (covering)', () => {
        const { flow } = flowIn('covering');
        flow.beginCave(2);
        expect(flow.recordSentryPickup()).toBe('ignored');
        expect(flow.sentryProgress().collected).toBe(0);
    });

    it('ignores pickups behind the intro and in the old cave during an exit', () => {
        for (const phase of ['boot', 'menu', 'exitPending', 'covering', 'covered'] as FlowPhase[]) {
            const { flow } = flowIn(phase);
            flow.beginCave(2);
            expect(flow.recordSentryPickup()).toBe('ignored');
            expect(flow.sentryProgress().collected).toBe(0);
        }
    });

    it('a pickup in the same step as the exit is ignored', () => {
        const { flow } = flowIn('playing');
        flow.beginCave(1);
        flow.requestExit();
        expect(flow.recordSentryPickup()).toBe('ignored');
    });

    it('beginCave resets progress, endCave clears it, and targets are sanitized', () => {
        const { flow } = flowIn('playing');
        flow.beginCave(2);
        flow.recordSentryPickup();
        flow.beginCave(4);
        expect(flow.sentryProgress()).toEqual({ collected: 0, target: 4 });
        flow.endCave();
        expect(flow.sentryProgress()).toEqual({ collected: 0, target: 0 });
        flow.beginCave(-2);
        expect(flow.sentryProgress().target).toBe(0);
        flow.beginCave(2.7);
        expect(flow.sentryProgress().target).toBe(2);
    });
});

describe('GameFlow: seed override', () => {
    it('is consumed exactly once', () => {
        const { flow } = makeFlow('abc');
        expect(flow.takeSeedOverride()).toBe('abc');
        expect(flow.takeSeedOverride()).toBeNull();
    });

    it('treats an empty string as no override', () => {
        expect(new GameFlow({ tutorialRoomCount: 3, seedOverride: '' }).takeSeedOverride()).toBeNull();
        expect(new GameFlow({ tutorialRoomCount: 3 }).takeSeedOverride()).toBeNull();
    });
});

describe('GameFlow: depth override (?debug&depth=)', () => {
    it('is consumed exactly once, by the first procedural level', () => {
        const flow = new GameFlow({ tutorialRoomCount: ROOMS, seedOverride: 'abc', depthOverride: 6 });
        expect(flow.takeDepthOverride()).toBe(6);
        expect(flow.takeDepthOverride()).toBeNull();
        // The seed override is independent and still pending
        expect(flow.takeSeedOverride()).toBe('abc');
    });

    it('ignores a missing or invalid depth', () => {
        for (const depthOverride of [undefined, null, 0, -3, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(new GameFlow({ tutorialRoomCount: ROOMS, depthOverride }).takeDepthOverride(), String(depthOverride)).toBeNull();
        }
    });

    it('does not depend on the phase (taken whenever the next procedural cave is built)', () => {
        const flow = new GameFlow({ tutorialRoomCount: ROOMS, depthOverride: 4 });
        expect(flow.startTutorial()).toBe(true);
        expect(flow.startPlay()).toBe(true);
        expect(flow.takeDepthOverride()).toBe(4);
    });
});

describe('GameFlow: a cave link\'s depth carries on (linkDepth)', () => {
    const linked = () => new GameFlow({ tutorialRoomCount: ROOMS, seedOverride: 'abc', depthOverride: 6, linkDepth: 6 });

    it('6, then 7, then 8', () => {
        const flow = linked();
        expect(flow.linkedNextDepth).toBe(6);
        flow.startPlay();
        runExit(flow);
        expect(flow.linkedNextDepth).toBe(7);
        runExit(flow);
        expect(flow.linkedNextDepth).toBe(8);
    });

    it('a light-out restart and a refused exit do not go deeper', () => {
        const flow = linked();
        expect(flow.requestExit()).toBe(false);
        flow.startPlay();
        runDeath(flow, { seed: 'abc', depth: 6 });
        expect(flow.linkedNextDepth).toBe(6);
    });

    it('tutorial rooms do not count: the cave after them is the linked depth', () => {
        const flow = linked();
        flow.startTutorial();
        flow.startPlay();
        for (let room = 0; room < ROOMS; room++) runExit(flow);
        expect(flow.tutorialIndex).toBeNull();
        expect(flow.linkedNextDepth).toBe(6);
    });

    it('stays null without a link, `?debug&depth=` included', () => {
        const flow = new GameFlow({ tutorialRoomCount: ROOMS, depthOverride: 6 });
        flow.startPlay();
        runExit(flow);
        expect(flow.linkedNextDepth).toBeNull();
    });
});

describe('GameFlow: light out (restart)', () => {
    it('accepts one death per cave, only while playing', () => {
        const { flow } = flowIn('playing');
        expect(flow.requestDeath(null)).toBe(true);
        expect(flow.requestDeath(null)).toBe(false);
        expect(flow.phase).toBe('deathPending');
    });

    for (const from of ALL_PHASES.filter(p => p !== 'playing')) {
        it(`is refused in ${from}: phase, kind and overrides unchanged`, () => {
            const { flow } = flowIn(from);
            const kind = flow.transitionKind;
            expect(flow.requestDeath({ seed: 'abc', depth: 4 })).toBe(false);
            expect(flow.phase).toBe(from);
            expect(flow.transitionKind).toBe(kind);
            expect(flow.takeSeedOverride()).toBeNull();
            expect(flow.takeDepthOverride()).toBeNull();
        });
    }

    it('an exit first wins: the death is refused and the exit leads on', () => {
        const { flow } = flowIn('playing');
        expect(flow.requestExit()).toBe(true);
        expect(flow.requestDeath({ seed: 'abc', depth: 4 })).toBe(false);
        expect(flow.transitionKind).toBe('exit');
        flow.beginTransition();
        flow.coverComplete();
        expect(flow.takeSwap()).toEqual({ kind: 'depth', handoff: false });
        expect(flow.takeSeedOverride()).toBeNull();
    });

    it('a death first wins: a later exit is refused and the swap rebuilds the current level', () => {
        const { flow } = makeFlow();
        flow.startTutorial();
        flow.startPlay();
        expect(flow.requestDeath(null)).toBe(true);
        expect(flow.requestExit()).toBe(false);
        flow.beginTransition();
        flow.coverComplete();
        expect(flow.takeSwap()).toEqual({ kind: 'tutorial', index: 0 });
    });

    it('transitionKind is null at rest and stays set from the request until the reveal ends', () => {
        const { flow } = makeFlow();
        expect(flow.transitionKind).toBeNull();
        flow.startPlay();
        expect(flow.transitionKind).toBeNull();
        flow.requestDeath(null);
        expect(flow.transitionKind).toBe('restart');
        flow.beginTransition();
        flow.coverComplete();
        flow.takeSwap();
        expect(flow.phase).toBe('revealing');
        expect(flow.transitionKind).toBe('restart');
        flow.revealComplete();
        expect(flow.transitionKind).toBeNull();
        flow.pauseForMenu();
        expect(flow.transitionKind).toBeNull();
    });

    it('keeps the tutorial room (Room 2 stays Room 2; the last room never hands off)', () => {
        const { flow } = makeFlow();
        flow.startTutorial();
        flow.startPlay();
        runExit(flow); // -> Room 2
        expect(runDeath(flow, null)).toEqual({ kind: 'tutorial', index: 1 });
        expect(flow.tutorialIndex).toBe(1);
        expect(flow.nextLevel()).toEqual({ kind: 'tutorial', index: 2 });
        runExit(flow); // -> Room 3 (last)
        expect(runDeath(flow, null)).toEqual({ kind: 'tutorial', index: 2 });
        expect(flow.tutorialIndex).toBe(2);
        expect(flow.nextLevel()).toEqual({ kind: 'depth', handoff: true });
    });

    it('re-arms a procedural cave as the one-shot overrides at the swap, used once', () => {
        const { flow } = flowIn('playing');
        expect(flow.requestDeath({ seed: 'abc', depth: 4 })).toBe(true);
        expect(flow.takeSeedOverride()).toBeNull(); // nothing before the swap
        flow.beginTransition();
        flow.coverComplete();
        expect(flow.takeSwap()).toEqual({ kind: 'depth', handoff: false });
        expect(flow.takeSeedOverride()).toBe('abc');
        expect(flow.takeDepthOverride()).toBe(4);
        expect(flow.takeSeedOverride()).toBeNull();
        expect(flow.takeDepthOverride()).toBeNull();
    });

    it('stores no cave in tutorial, nor an empty seed or a bad depth', () => {
        const cases: [boolean, CaveKey][] = [
            [true, { seed: 'abc', depth: 2 }],
            [false, { seed: '', depth: 2 }],
            [false, { seed: 'abc', depth: 0 }],
            [false, { seed: 'abc', depth: 2.5 }],
        ];
        for (const [tutorial, cave] of cases) {
            const { flow } = makeFlow();
            if (tutorial) flow.startTutorial();
            flow.startPlay();
            runDeath(flow, cave);
            expect(flow.takeSeedOverride(), JSON.stringify(cave)).toBeNull();
            expect(flow.takeDepthOverride(), JSON.stringify(cave)).toBeNull();
        }
    });

    it('a refused death leaves nothing behind for a later exit', () => {
        const { flow } = flowIn('exitPending');
        expect(flow.requestDeath({ seed: 'abc', depth: 4 })).toBe(false);
        flow.beginTransition();
        flow.coverComplete();
        flow.takeSwap();
        expect(flow.takeSeedOverride()).toBeNull();
        expect(flow.takeDepthOverride()).toBeNull();
    });

    it('does not count Sentry pickups while the light goes out', () => {
        const { flow } = flowIn('playing');
        flow.beginCave(2);
        flow.requestDeath(null);
        expect(flow.recordSentryPickup()).toBe('ignored');
    });
});
