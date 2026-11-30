import { describe, it, expect } from 'vitest';
import { LevelLifecycle, LifecycleStep } from './LevelLifecycle';

function recordingSteps(names: string[], log: string[]): LifecycleStep[] {
    return names.map(name => ({
        name,
        attach: () => log.push(`+${name}`),
        detach: () => log.push(`-${name}`),
    }));
}

describe('LevelLifecycle', () => {
    it('attaches in order and detaches in reverse', () => {
        const log: string[] = [];
        const lc = new LevelLifecycle(recordingSteps(['physics', 'stage', 'level', 'bindings'], log));
        lc.attach();
        lc.detach();
        expect(log).toEqual(['+physics', '+stage', '+level', '+bindings', '-bindings', '-level', '-stage', '-physics']);
    });

    it('reports its order and attached state', () => {
        const lc = new LevelLifecycle(recordingSteps(['a', 'b'], []));
        expect(lc.order()).toEqual(['a', 'b']);
        expect(lc.isAttached()).toBe(false);
        lc.attach();
        expect(lc.isAttached()).toBe(true);
        lc.detach();
        expect(lc.isAttached()).toBe(false);
    });

    it('refuses double attach and double detach', () => {
        const log: string[] = [];
        const lc = new LevelLifecycle(recordingSteps(['a'], log));
        expect(() => lc.detach()).toThrow();
        lc.attach();
        expect(() => lc.attach()).toThrow();
        lc.detach();
        expect(() => lc.detach()).toThrow();
        expect(log).toEqual(['+a', '-a']);
    });

    it('rebuild detaches, runs the callback with everything detached, then re-attaches', () => {
        const log: string[] = [];
        const lc = new LevelLifecycle(recordingSteps(['a', 'b'], log));
        lc.attach();
        log.length = 0;
        lc.rebuild(() => {
            expect(lc.isAttached()).toBe(false);
            log.push('between');
        });
        expect(log).toEqual(['-b', '-a', 'between', '+a', '+b']);
        expect(lc.isAttached()).toBe(true);
    });

    it('later steps can rely on state produced by earlier steps', () => {
        let world: { id: number } | null = null;
        let levelWorld: number | null = null;
        let counter = 0;
        const lc = new LevelLifecycle([
            { name: 'world', attach: () => { world = { id: ++counter }; }, detach: () => { world = null; } },
            {
                name: 'level',
                attach: () => { levelWorld = world!.id; },
                detach: () => { expect(world).not.toBeNull(); levelWorld = null; }, // world still alive here
            },
        ]);
        lc.attach();
        expect(levelWorld).toBe(1);
        lc.rebuild();
        expect(levelWorld).toBe(2);
        lc.detach();
        expect(world).toBeNull();
        expect(levelWorld).toBeNull();
    });

    it('rejects duplicate step names', () => {
        expect(() => new LevelLifecycle(recordingSteps(['a', 'a'], []))).toThrow(/Duplicate/);
    });

    it('an empty lifecycle is valid', () => {
        const lc = new LevelLifecycle([]);
        lc.attach();
        lc.detach();
        expect(lc.order()).toEqual([]);
    });
});
