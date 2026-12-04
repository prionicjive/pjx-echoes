import { describe, expect, it } from 'vitest';
import { DebugConfig } from '../config/DebugConfig';
import { createDebugFlags, type DebugToggleKey } from './DebugFlags';

const KEYS: DebugToggleKey[] = [
    'showDebugText', 'showLights', 'showWallRim', 'showCollisionMarkers', 'onlyDisplayInPlayerView', 'showContourWireframe', 'showMapReveal',
];

describe('?debug parsing', () => {
    it.each(['?debug', '?debug=1', '?perf&debug', '?seed=abc&debug', 'debug'])('%s turns debug on', search => {
        expect(createDebugFlags(search).flags.enabled).toBe(true);
    });

    it.each(['', '?', '?perf', '?seed=debug', '?debugx', '?nodebug'])('%j leaves debug off', search => {
        const { flags, toggles } = createDebugFlags(search);
        expect(flags.enabled).toBe(false);
        expect(toggles).toBeNull();
    });
});

describe('debug off (normal play)', () => {
    it('is the frozen DebugConfig defaults and nothing else', () => {
        const { flags } = createDebugFlags('');
        expect(Object.isFrozen(flags)).toBe(true);
        expect(flags).toEqual({ enabled: false, ...DebugConfig });
        expect(flags.showLights).toBe(true);
        expect(flags.showMapReveal).toBe(true);
        for (const key of KEYS.filter(k => k !== 'showLights' && k !== 'showMapReveal')) expect(flags[key], key).toBe(false);
    });

    it('cannot be written, and DebugConfig itself is frozen', () => {
        const { flags } = createDebugFlags('');
        expect(() => { (flags as { showWallRim: boolean }).showWallRim = true; }).toThrow();
        expect(Object.isFrozen(DebugConfig)).toBe(true);
    });

    it('is one shared object (no per-page allocation)', () => {
        expect(createDebugFlags('').flags).toBe(createDebugFlags('?perf').flags);
    });
});

describe('debug on', () => {
    it('starts from the defaults with enabled set', () => {
        expect(createDebugFlags('?debug').flags).toEqual({ enabled: true, ...DebugConfig });
    });

    it.each(KEYS)('toggling %s flips only that flag, visible through the read-only view', key => {
        const { flags, toggles } = createDebugFlags('?debug');
        const before = { ...flags };
        expect(toggles!.toggle(key)).toBe(!before[key]);
        expect(flags[key]).toBe(!before[key]);
        for (const other of KEYS.filter(k => k !== key)) expect(flags[other], other).toBe(before[other]);
        expect(toggles!.toggle(key)).toBe(before[key]);
        expect(flags).toEqual(before);
    });

    it('never touches DebugConfig or other instances', () => {
        const a = createDebugFlags('?debug');
        const b = createDebugFlags('?debug');
        a.toggles!.toggle('onlyDisplayInPlayerView');
        expect(a.flags.onlyDisplayInPlayerView).toBe(true);
        expect(b.flags.onlyDisplayInPlayerView).toBe(false);
        expect(DebugConfig.onlyDisplayInPlayerView).toBe(false);
        expect(createDebugFlags('').flags.onlyDisplayInPlayerView).toBe(false);
    });
});
