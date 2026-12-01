import { describe, expect, it } from 'vitest';
import { AnimationSlot } from './AnimationSlot';

/** A controllable stand-in for a gsap timeline. */
function fakeAnimation() {
    const anim = { killed: false, complete: () => {}, kill() { anim.killed = true; } };
    const start = (onComplete: () => void) => { anim.complete = onComplete; return anim; };
    return { anim, start };
}

/** Settled value of a promise, or 'pending'. */
async function state<T>(p: Promise<T>): Promise<T | 'pending'> {
    return Promise.race([p, new Promise<'pending'>(r => setTimeout(() => r('pending'), 0))]);
}

describe('AnimationSlot', () => {
    it('resolves true when the animation completes', async () => {
        const slot = new AnimationSlot();
        const a = fakeAnimation();
        const p = slot.run(a.start);
        expect(await state(p)).toBe('pending');
        a.anim.complete();
        expect(await p).toBe(true);
        expect(a.anim.killed).toBe(false);
    });

    it('a new run kills the in-flight animation and resolves its promise with false', async () => {
        const slot = new AnimationSlot();
        const first = fakeAnimation();
        const second = fakeAnimation();
        const p1 = slot.run(first.start);
        const p2 = slot.run(second.start);
        expect(first.anim.killed).toBe(true);
        expect(await p1).toBe(false);
        expect(await state(p2)).toBe('pending');
        second.anim.complete();
        expect(await p2).toBe(true);
    });

    it('cancel() kills and resolves false; a second cancel is a no-op', async () => {
        const slot = new AnimationSlot();
        const a = fakeAnimation();
        const p = slot.run(a.start);
        slot.cancel();
        slot.cancel();
        expect(a.anim.killed).toBe(true);
        expect(await p).toBe(false);
    });

    it('a late completion from a superseded animation does not touch the newer one', async () => {
        const slot = new AnimationSlot();
        const first = fakeAnimation();
        const second = fakeAnimation();
        const p1 = slot.run(first.start);
        const p2 = slot.run(second.start);
        first.anim.complete(); // Stray callback after kill
        expect(await p1).toBe(false); // Already settled; a promise resolves once
        slot.cancel(); // Must still reach the second animation
        expect(second.anim.killed).toBe(true);
        expect(await p2).toBe(false);
    });

    it('handles an animation that completes synchronously', async () => {
        const slot = new AnimationSlot();
        const sync = { killed: false, kill() { sync.killed = true; } };
        const p = slot.run(onComplete => { onComplete(); return sync; });
        expect(await p).toBe(true);
        slot.cancel(); // Nothing in flight: must not kill the finished one
        expect(sync.killed).toBe(false);
    });
});
