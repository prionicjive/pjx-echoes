import { describe, expect, it } from 'vitest';
import {
    ControlSettings, DEFAULT_CONTROL_SETTINGS, sanitizeControlSettings, type ControlSettingsData,
} from './ControlSettings.ts';

function memoryStore(initial: ControlSettingsData = { ...DEFAULT_CONTROL_SETTINGS }) {
    let data = { ...initial };
    let writes = 0;
    return {
        get: () => data,
        update: (patch: Partial<ControlSettingsData>) => { data = { ...data, ...patch }; writes++; },
        writes: () => writes,
    };
}

describe('ControlSettings (#142)', () => {
    it('defaults to the existing schemes on both devices', () => {
        expect(DEFAULT_CONTROL_SETTINGS).toEqual({ padThrust: false, mouseFollow: false });
        expect(Object.isFrozen(DEFAULT_CONTROL_SETTINGS)).toBe(true);
    });

    it('sanitizes junk to the defaults, field by field', () => {
        expect(sanitizeControlSettings(null, DEFAULT_CONTROL_SETTINGS)).toEqual(DEFAULT_CONTROL_SETTINGS);
        expect(sanitizeControlSettings({ padThrust: true, mouseFollow: 'yes' }, DEFAULT_CONTROL_SETTINGS))
            .toEqual({ padThrust: true, mouseFollow: false });
    });

    it('persists a change once and notifies; a repeat is a no-op', () => {
        const store = memoryStore();
        const settings = new ControlSettings(store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.padThrust));
        settings.set('padThrust', true);
        settings.set('padThrust', true);
        expect(settings.isOn('padThrust')).toBe(true);
        expect(store.writes()).toBe(1);
        expect(seen).toEqual([true]);
    });
});
