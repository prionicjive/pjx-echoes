import { describe, expect, it } from 'vitest';
import {
    DEFAULT_MODE_SETTINGS, ModeSettings, sanitizeModeSettings, type ModeSettingsData, type ModeSettingsStore,
} from './ModeSettings';

function memoryStore(initial: ModeSettingsData = { ...DEFAULT_MODE_SETTINGS }) {
    let data = initial;
    let writes = 0;
    const store: ModeSettingsStore = {
        get: () => data,
        update: patch => { data = { ...data, ...patch }; writes++; },
    };
    return { store, writes: () => writes, data: () => data };
}

describe('sanitizeModeSettings', () => {
    it('defaults every mode off (normal play and the OG capture are unmodified)', () => {
        expect(DEFAULT_MODE_SETTINGS).toEqual({ hardcore: false, sentryEchoes: false });
        expect(Object.isFrozen(DEFAULT_MODE_SETTINGS)).toBe(true);
    });

    it.each([
        null, undefined, 42, 'x', [], {},
        { hardcore: 'true' }, { hardcore: 1 }, { hardcore: null }, { sentryEchoes: 'yes' }, { sentryEchoes: 0 },
    ])('falls back to the defaults for %j', raw => {
        expect(sanitizeModeSettings(raw, DEFAULT_MODE_SETTINGS)).toEqual({ hardcore: false, sentryEchoes: false });
    });

    it('keeps valid booleans and drops unknown fields', () => {
        expect(sanitizeModeSettings({ hardcore: true, sentryEchoes: true, extra: 5 }, DEFAULT_MODE_SETTINGS))
            .toEqual({ hardcore: true, sentryEchoes: true });
    });

    it('sanitizes each field on its own (a settings file from before Sentry Echoes keeps Hardcore)', () => {
        expect(sanitizeModeSettings({ hardcore: true }, DEFAULT_MODE_SETTINGS)).toEqual({ hardcore: true, sentryEchoes: false });
        expect(sanitizeModeSettings({ hardcore: 'x', sentryEchoes: true }, DEFAULT_MODE_SETTINGS))
            .toEqual({ hardcore: false, sentryEchoes: true });
    });
});

describe('ModeSettings', () => {
    it('reads the stored value', () => {
        expect(new ModeSettings(memoryStore({ ...DEFAULT_MODE_SETTINGS, hardcore: true }).store).hardcore).toBe(true);
        expect(new ModeSettings(memoryStore().store).hardcore).toBe(false);
    });

    it('persists a change and notifies once with the new settings', () => {
        const mem = memoryStore();
        const settings = new ModeSettings(mem.store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.hardcore));

        settings.setHardcore(true);
        expect(settings.hardcore).toBe(true);
        expect(mem.data().hardcore).toBe(true);
        expect(seen).toEqual([true]);
    });

    it('does not write or notify when the value is unchanged', () => {
        const mem = memoryStore();
        const settings = new ModeSettings(mem.store);
        let calls = 0;
        settings.onChange(() => calls++);

        settings.setHardcore(false);
        expect(mem.writes()).toBe(0);
        expect(calls).toBe(0);
    });

    it('toggleHardcore flips and returns the new value', () => {
        const settings = new ModeSettings(memoryStore().store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.hardcore));
        expect(settings.toggleHardcore()).toBe(true);
        expect(settings.toggleHardcore()).toBe(false);
        expect(seen).toEqual([true, false]);
    });

    it('generic flag accessors read, persist and notify like setHardcore', () => {
        const mem = memoryStore();
        const settings = new ModeSettings(mem.store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.hardcore));

        expect(settings.isOn('hardcore')).toBe(false);
        expect(settings.activeFlags(['hardcore'])).toEqual([]);
        settings.set('hardcore', true);
        expect(settings.isOn('hardcore')).toBe(true);
        expect(settings.hardcore).toBe(true);
        expect(mem.data().hardcore).toBe(true);
        expect(settings.activeFlags(['hardcore'])).toEqual(['hardcore']);

        settings.set('hardcore', true); // Unchanged: no write, no event
        expect(mem.writes()).toBe(1);
        expect(seen).toEqual([true]);
    });

    it('stops notifying after unsubscribe', () => {
        const settings = new ModeSettings(memoryStore().store);
        let calls = 0;
        const off = settings.onChange(() => calls++);
        settings.toggleHardcore();
        off();
        settings.toggleHardcore();
        expect(calls).toBe(1);
    });
});
