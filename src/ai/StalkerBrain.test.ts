import { afterEach, describe, expect, it, vi } from 'vitest';
import { MovementConfig } from '../config/MovementConfig';
import { StalkerConfig } from '../config/StalkerConfig';
import type { Point } from '../utils/types';
import type { NavPath } from './NavGrid';
import { StalkerBrain, createStrategy, steerVelocity, type StalkerView, type Steer } from './StalkerBrain';

const DT = 1 / 60;
const cfg = StalkerConfig;
/** The pursuit speeds as played (base × `pursuitSpeedScale`). */
const hunt = cfg.speed.hunt * cfg.pursuitSpeedScale;
const wander = cfg.speed.wander * cfg.pursuitSpeedScale;

/** Open field: every target is in a clear line; wander picks (x + 2, y). */
const openNav: NavPath = {
    steerTarget(_x, _y, tx, ty, _lookAhead, out: Point) { out.x = tx; out.y = ty; return true; },
    randomOpenNear(x, y, _r, random, out: Point) { random(); out.x = x + 2; out.y = y; return true; },
};
const wallNav: NavPath = {
    steerTarget: () => false,
    randomOpenNear: () => false,
};

function view(over: Partial<StalkerView> = {}): StalkerView {
    return { x: 0, y: 0, vx: 0, vy: 0, playerX: 10, playerY: 0, playerVisible: false, ...over };
}
const steer = (): Steer => ({ vx: 0, vy: 0 });
const seq = () => { let i = 0; return () => (i++ % 10) / 10; };

describe('senses strategy', () => {
    it('wanders while idle, then hunts on sight', () => {
        const brain = new StalkerBrain('senses', seq());
        const out = brain.step(view(), DT, openNav, steer());
        expect(brain.mode).toBe('idle');
        expect(out.vx).toBeCloseTo(wander);

        brain.step(view({ playerVisible: true }), DT, openNav, out);
        expect(brain.mode).toBe('hunt');
        expect(out.vx).toBeCloseTo(hunt);
    });

    it('hears a pulse inside hearRange and hunts its origin, but not beyond it', () => {
        const brain = new StalkerBrain('senses', seq());
        expect(brain.heard(cfg.senses.hearRange + 1, 0, 0, 0)).toBe(false);
        expect(brain.mode).toBe('idle');
        expect(brain.heard(0, -5, 0, 0)).toBe(true);
        expect(brain.mode).toBe('hunt');
        const out = brain.step(view(), DT, openNav, steer());
        expect(out.vy).toBeCloseTo(-hunt);
    });

    it('holds at the last known spot (search) and gives up after giveUpSeconds without contact', () => {
        const brain = new StalkerBrain('senses', seq());
        brain.heard(0.2, 0, 0, 0); // within arriveRadius
        brain.step(view(), DT, openNav, steer());
        expect(brain.mode).toBe('search');

        let t = DT;
        while (t < cfg.senses.giveUpSeconds - 0.1) { brain.step(view(), DT, openNav, steer()); t += DT; }
        expect(brain.mode).toBe('search');
        for (let i = 0; i < 12; i++) brain.step(view(), DT, openNav, steer());
        expect(brain.mode).toBe('idle');
    });

    it('seeing the player again resets the give-up timer', () => {
        const brain = new StalkerBrain('senses', seq());
        brain.heard(5, 0, 0, 0);
        const steps = Math.round((cfg.senses.giveUpSeconds - 1) / DT);
        for (let i = 0; i < steps; i++) brain.step(view(), DT, openNav, steer());
        brain.step(view({ playerVisible: true }), DT, openNav, steer());
        for (let i = 0; i < steps; i++) brain.step(view(), DT, openNav, steer());
        expect(brain.mode).toBe('hunt');
    });

    it('holds (never rams) when the target is unreachable', () => {
        const brain = new StalkerBrain('senses', seq());
        const out = brain.step(view({ playerVisible: true }), DT, wallNav, steer());
        expect(brain.mode).toBe('hunt');
        expect(out).toEqual({ vx: 0, vy: 0 });
    });
});

describe('alwaysKnows strategy', () => {
    it('hunts the live player position and never idles', () => {
        const brain = new StalkerBrain('alwaysKnows', seq());
        const out = brain.step(view({ playerX: 0, playerY: 10 }), DT, openNav, steer());
        expect(brain.mode).toBe('hunt');
        expect(out.vy).toBeCloseTo(hunt);
        for (let i = 0; i < 600; i++) brain.step(view(), DT, openNav, steer());
        expect(brain.mode).toBe('hunt');
    });
});

describe('StalkerBrain shared behaviour', () => {
    it('a LIDAR hit stuns (zero velocity), then it hunts the shooter', () => {
        const brain = new StalkerBrain('senses', seq());
        brain.hitBy(-8, 0);
        const out = brain.step(view(), DT, openNav, steer());
        expect(brain.mode).toBe('stunned');
        expect(brain.stunned).toBe(true);
        expect(out).toEqual({ vx: 0, vy: 0 });

        for (let i = 0; i < Math.ceil(cfg.lidarHit.stunSeconds / DT) + 1; i++) brain.step(view(), DT, openNav, out);
        expect(brain.mode).toBe('hunt');
        expect(out.vx).toBeCloseTo(-hunt);
    });

    it('one touch, one sting: it retreats from the player and ignores touches meanwhile', () => {
        const brain = new StalkerBrain('alwaysKnows', seq());
        expect(brain.touched()).toBe(true);
        expect(brain.touched()).toBe(false);
        const out = brain.step(view({ playerX: 1, playerY: 0 }), DT, openNav, steer());
        expect(brain.mode).toBe('retreat');
        expect(out.vx).toBeCloseTo(-cfg.speed.retreat); // retreat is never scaled

        for (let i = 0; i < Math.ceil(cfg.touch.retreatSeconds / DT) + 1; i++) brain.step(view(), DT, openNav, out);
        expect(brain.mode).toBe('hunt');
        expect(brain.touched()).toBe(true);
    });

    it('swapping the strategy starts fresh; the same name is a no-op', () => {
        const brain = new StalkerBrain('senses', seq());
        brain.heard(5, 0, 0, 0);
        brain.setStrategy('senses');
        expect(brain.mode).toBe('hunt');
        brain.setStrategy('alwaysKnows');
        expect(brain.strategyName).toBe('alwaysKnows');
        brain.setStrategy('senses');
        expect(brain.mode).toBe('idle');
    });

    it('drops look-ahead to 1 once stuck', () => {
        const lookAheads: number[] = [];
        const spy: NavPath = {
            steerTarget(_x, _y, tx, ty, lookAhead, out) { lookAheads.push(lookAhead); out.x = tx; out.y = ty; return true; },
            randomOpenNear: () => false,
        };
        const brain = new StalkerBrain('alwaysKnows', seq());
        const steps = Math.ceil(cfg.nav.stuckSeconds / DT) + 2;
        for (let i = 0; i < steps; i++) brain.step(view(), DT, spy, steer()); // wants 3.5 m/s, moves 0
        expect(lookAheads[0]).toBe(cfg.nav.lookAheadTiles);
        expect(lookAheads[lookAheads.length - 1]).toBe(1);
        brain.step(view({ vx: 3 }), DT, spy, steer());
        expect(lookAheads[lookAheads.length - 1]).toBe(cfg.nav.lookAheadTiles);
    });
});

describe('steerVelocity', () => {
    it('changes velocity by at most maxAccel * dt', () => {
        const out = steerVelocity(0, 0, 10, 0, 12, DT, steer());
        expect(out.vx).toBeCloseTo(12 * DT);
        expect(out.vy).toBe(0);
        expect(steerVelocity(1, 1, 1.05, 1, 12, DT, steer())).toEqual({ vx: 1.05, vy: 1 });
    });
});

describe('determinism', () => {
    afterEach(() => vi.restoreAllMocks());

    it('the same random sequence gives the same steering, and Math.random is never called', () => {
        const spy = vi.spyOn(Math, 'random');
        const run = () => {
            const brain = new StalkerBrain('senses', seq());
            const trace: number[] = [];
            const out = steer();
            for (let i = 0; i < 400; i++) {
                brain.step(view({ x: i * 0.01, playerVisible: i > 200 && i < 260 }), DT, openNav, out);
                trace.push(out.vx, out.vy);
            }
            return trace;
        };
        expect(run()).toEqual(run());
        expect(createStrategy('senses', seq()).mode).toBe('idle');
        expect(spy).not.toHaveBeenCalled();
    });
});

describe('pursuit speed scale (#206)', () => {
    it('is slightly faster than the base speeds and still well under the player', () => {
        expect(cfg.pursuitSpeedScale).toBeGreaterThan(1);
        expect(cfg.pursuitSpeedScale).toBeLessThanOrEqual(1.25);
        expect(hunt).toBeLessThan(MovementConfig.maxSpeed * 0.65); // the player can always outrun it
    });

    it('an explicit scale of 1 plays the base speeds (the ?debug A/B), and retreat ignores it', () => {
        const brain = new StalkerBrain('alwaysKnows', seq());
        const out = brain.step(view(), DT, openNav, steer(), 1);
        expect(out.vx).toBeCloseTo(cfg.speed.hunt);
        brain.touched();
        brain.step(view({ playerX: 1 }), DT, openNav, out, 2);
        expect(out.vx).toBeCloseTo(-cfg.speed.retreat);
    });
});
