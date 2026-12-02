import { describe, expect, it } from 'vitest';
import { Emitter } from './Emitter';

describe('Emitter', () => {
    it('calls every listener in subscription order with the payload', () => {
        const e = new Emitter<number>();
        const log: string[] = [];
        e.on(v => log.push(`a${v}`));
        e.on(v => log.push(`b${v}`));
        e.emit(1);
        e.emit(2);
        expect(log).toEqual(['a1', 'b1', 'a2', 'b2']);
    });

    it('a second subscriber does not replace the first', () => {
        const e = new Emitter<boolean>();
        const a: boolean[] = [];
        const b: boolean[] = [];
        e.on(v => a.push(v));
        e.on(v => b.push(v));
        e.emit(true);
        expect(a).toEqual([true]);
        expect(b).toEqual([true]);
    });

    it('unsubscribe stops delivery and is idempotent', () => {
        const e = new Emitter<number>();
        const log: number[] = [];
        const off = e.on(v => log.push(v));
        const keep: number[] = [];
        e.on(v => keep.push(v));
        e.emit(1);
        off();
        off();
        e.emit(2);
        expect(log).toEqual([1]);
        expect(keep).toEqual([1, 2]);
    });

    it('the same function subscribed twice runs twice, and each handle removes only its own entry', () => {
        const e = new Emitter();
        let calls = 0;
        const fn = () => { calls++; };
        const off1 = e.on(fn);
        e.on(fn);
        e.emit();
        expect(calls).toBe(2);
        off1();
        e.emit();
        expect(calls).toBe(3);
    });

    it('a listener can unsubscribe itself during emit; the others still run', () => {
        const e = new Emitter();
        const log: string[] = [];
        const off = e.on(() => { log.push('once'); off(); });
        e.on(() => log.push('always'));
        e.emit();
        e.emit();
        expect(log).toEqual(['once', 'always', 'always']);
    });

    it('unsubscribing a later listener during emit skips it in that same emit', () => {
        const e = new Emitter();
        const log: string[] = [];
        e.on(() => { log.push('first'); offSecond(); });
        const offSecond = e.on(() => log.push('second'));
        e.on(() => log.push('third'));
        e.emit();
        expect(log).toEqual(['first', 'third']);
    });

    it('a listener added during emit first runs on the next emit', () => {
        const e = new Emitter();
        const log: string[] = [];
        let added = false;
        e.on(() => {
            log.push('outer');
            if (!added) { added = true; e.on(() => log.push('inner')); }
        });
        e.emit();
        expect(log).toEqual(['outer']);
        e.emit();
        expect(log).toEqual(['outer', 'outer', 'inner']);
    });

    it('Emitter<void> emits with no argument; emitting with no listeners is a no-op', () => {
        const e = new Emitter();
        expect(() => e.emit()).not.toThrow();
        let fired = 0;
        e.on(() => { fired++; });
        e.emit();
        expect(fired).toBe(1);
    });

    it('a throwing listener propagates', () => {
        const e = new Emitter();
        e.on(() => { throw new Error('boom'); });
        expect(() => e.emit()).toThrow('boom');
    });
});
