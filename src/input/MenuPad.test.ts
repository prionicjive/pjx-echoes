import { describe, expect, it } from 'vitest';
import { MenuPad, type MenuPadInput, type MenuPadOptions } from './MenuPad';

const OPTIONS: MenuPadOptions = { stickEngage: 0.5, stickRelease: 0.3, repeatDelayMs: 400, repeatIntervalMs: 100 };

const A = 0, B = 1, START = 9, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

function pad(down: number[] = [], stick = { x: 0, y: 0 }, connected = true): MenuPadInput {
    const isDown: boolean[] = [];
    for (const b of down) isDown[b] = true;
    return { connected, leftStick: stick, isDown };
}

describe('MenuPad: directions', () => {
    it('a D-pad press fires at once, then waits the initial delay, then repeats at the interval', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([DOWN]), 0)).toEqual(['down']);
        expect(mp.update(pad([DOWN]), 399)).toEqual([]);
        expect(mp.update(pad([DOWN]), 400)).toEqual(['down']);
        expect(mp.update(pad([DOWN]), 499)).toEqual([]);
        expect(mp.update(pad([DOWN]), 500)).toEqual(['down']);
    });
    it('releasing resets the timing: a new press fires immediately again', () => {
        const mp = new MenuPad(OPTIONS);
        mp.update(pad([LEFT]), 0);
        expect(mp.update(pad(), 10)).toEqual([]);
        expect(mp.update(pad([LEFT]), 20)).toEqual(['left']);
    });
    it('changing direction fires the new one immediately and restarts the delay', () => {
        const mp = new MenuPad(OPTIONS);
        mp.update(pad([RIGHT]), 0);
        expect(mp.update(pad([UP]), 50)).toEqual(['up']);
        expect(mp.update(pad([UP]), 300)).toEqual([]);
        expect(mp.update(pad([UP]), 450)).toEqual(['up']);
    });
    it('a stalled frame does not burst repeats', () => {
        const mp = new MenuPad(OPTIONS);
        mp.update(pad([DOWN]), 0);
        expect(mp.update(pad([DOWN]), 5000)).toEqual(['down']);
        expect(mp.update(pad([DOWN]), 5050)).toEqual([]);
    });
});

describe('MenuPad: left stick', () => {
    it('uses the dominant axis (diagonals do not fire twice)', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([], { x: 0.9, y: 0.6 }), 0)).toEqual(['right']);
        const mp2 = new MenuPad(OPTIONS);
        expect(mp2.update(pad([], { x: -0.4, y: -0.8 }), 0)).toEqual(['up']);
        const mp3 = new MenuPad(OPTIONS);
        expect(mp3.update(pad([], { x: 0.2, y: 0.8 }), 0)).toEqual(['down']);
    });
    it('needs the engage threshold to start, and only drops out below the lower release threshold', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([], { x: 0.4, y: 0 }), 0)).toEqual([]); // below engage
        expect(mp.update(pad([], { x: 0.6, y: 0 }), 10)).toEqual(['right']);
        expect(mp.update(pad([], { x: 0.35, y: 0 }), 20)).toEqual([]); // still held (above release): no re-fire
        expect(mp.update(pad([], { x: 0.2, y: 0 }), 30)).toEqual([]); // released
        expect(mp.update(pad([], { x: 0.4, y: 0 }), 40)).toEqual([]); // back under engage: not a new move
        expect(mp.update(pad([], { x: 0.6, y: 0 }), 50)).toEqual(['right']);
    });
    it('a stick wobbling around the engage line does not retrigger', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([], { x: 0.55, y: 0 }), 0)).toEqual(['right']);
        for (let t = 10; t < 300; t += 10) {
            expect(mp.update(pad([], { x: t % 20 === 0 ? 0.45 : 0.55, y: 0 }), t)).toEqual([]);
        }
    });
    it('a stick near a diagonal sticks to its axis instead of flip-flopping', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([], { x: 0.9, y: 0.5 }), 0)).toEqual(['right']);
        for (let t = 10; t < 300; t += 10) {
            const y = t % 20 === 0 ? 0.95 : 0.85; // y wobbles past x but never clearly leads
            expect(mp.update(pad([], { x: 0.9, y }), t)).toEqual([]);
        }
        expect(mp.update(pad([], { x: 0.4, y: 0.9 }), 300)).toEqual(['down']); // a clear turn still switches
    });
    it('the D-pad wins over the stick', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([UP], { x: 0.9, y: 0 }), 0)).toEqual(['up']);
    });
});

describe('MenuPad: buttons', () => {
    it('A / B / Start fire once per press, in order, alongside a move', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([A]), 0)).toEqual(['confirm']);
        expect(mp.update(pad([A]), 16)).toEqual([]);
        expect(mp.update(pad(), 32)).toEqual([]);
        expect(mp.update(pad([B]), 48)).toEqual(['back']);
        expect(mp.update(pad([START]), 64)).toEqual(['start']);
        expect(mp.update(pad([DOWN, A]), 80)).toEqual(['down', 'confirm']);
    });
    it('a disconnected pad produces nothing', () => {
        const mp = new MenuPad(OPTIONS);
        mp.update(pad([A]), 0);
        expect(mp.update(pad([], { x: 1, y: 0 }, false), 16)).toEqual([]);
    });
    it('a reconnect re-arms: buttons or a stick held through it must be released first', () => {
        const mp = new MenuPad(OPTIONS);
        mp.update(pad(), 0);
        mp.update(pad([], { x: 0, y: 0 }, false), 16);
        expect(mp.update(pad([A], { x: 0, y: 0.9 }), 32)).toEqual([]); // reconnected with A and the stick held
        expect(mp.update(pad([A], { x: 0, y: 0.9 }), 1000)).toEqual([]); // no edge, no repeat
        expect(mp.update(pad(), 1016)).toEqual([]);
        expect(mp.update(pad([A]), 1032)).toEqual(['confirm']); // a fresh press works
    });
    it('the first connection is not re-armed: the press that revealed the pad counts', () => {
        const mp = new MenuPad(OPTIONS);
        expect(mp.update(pad([], { x: 0, y: 0 }, false), 0)).toEqual([]); // no pad exposed yet
        expect(mp.update(pad([START]), 16)).toEqual(['start']);
    });
});

describe('MenuPad.arm: whatever opened the menu must be released first', () => {
    it('the Start press that paused the game cannot resume it on the next frame', () => {
        const mp = new MenuPad(OPTIONS);
        mp.arm(pad([START]));                                     // menu opens while Start is still held
        expect(mp.update(pad([START]), 16)).toEqual([]);          // next frame: no synthetic edge
        expect(mp.update(pad([START]), 80)).toEqual([]);          // still held after a normal 80 ms press
        expect(mp.update(pad(), 96)).toEqual([]);                 // released
        expect(mp.update(pad([START]), 500)).toEqual(['start']);  // a genuine second press works
    });
    it('likewise for A and B held when the menu opens', () => {
        const mp = new MenuPad(OPTIONS);
        mp.arm(pad([A, B]));
        expect(mp.update(pad([A, B]), 16)).toEqual([]);
        mp.update(pad(), 32);
        expect(mp.update(pad([A]), 48)).toEqual(['confirm']);
        expect(mp.update(pad([A, B]), 64)).toEqual(['back']);
    });
    it('a stick or D-pad direction held at open stays silent until it returns to neutral', () => {
        const mp = new MenuPad(OPTIONS);
        mp.arm(pad([], { x: 0, y: 0.9 }));
        expect(mp.update(pad([], { x: 0, y: 0.9 }), 16)).toEqual([]);
        expect(mp.update(pad([], { x: 0, y: 0.9 }), 1000)).toEqual([]); // no repeat either
        expect(mp.update(pad([], { x: 0.9, y: 0 }), 1016)).toEqual([]); // still not neutral
        expect(mp.update(pad(), 1032)).toEqual([]);
        expect(mp.update(pad([DOWN]), 1048)).toEqual(['down']);
    });
    it('arming with a neutral pad changes nothing', () => {
        const mp = new MenuPad(OPTIONS);
        mp.arm(pad());
        expect(mp.update(pad([A]), 0)).toEqual(['confirm']);
        expect(mp.update(pad([LEFT]), 16)).toEqual(['left']);
    });
});
