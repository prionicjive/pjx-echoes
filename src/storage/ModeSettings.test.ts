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
    it('a fresh install plays masked with Sentry Echoes on (L-1, PLAY-2)', () => {
        expect(DEFAULT_MODE_SETTINGS).toEqual({ unmasked: false, sentryEchoes: true });
        expect(Object.isFrozen(DEFAULT_MODE_SETTINGS)).toBe(true);
        expect(new ModeSettings(memoryStore().store).masked).toBe(true);
    });

    it.each([
        null, undefined, 42, 'x', [], {},
        { unmasked: 'true' }, { unmasked: 1 }, { unmasked: null }, { sentryEchoes: 'yes' }, { sentryEchoes: 0 },
        { hardcore: 'false' },
    ])('falls back to the defaults for %j', raw => {
        expect(sanitizeModeSettings(raw, DEFAULT_MODE_SETTINGS)).toEqual(DEFAULT_MODE_SETTINGS);
    });

    it('keeps valid booleans and drops unknown fields', () => {
        expect(sanitizeModeSettings({ unmasked: true, sentryEchoes: false, extra: 5 }, DEFAULT_MODE_SETTINGS))
            .toEqual({ unmasked: true, sentryEchoes: false });
    });

    it('sanitizes each field on its own', () => {
        expect(sanitizeModeSettings({ unmasked: true }, DEFAULT_MODE_SETTINGS)).toEqual({ unmasked: true, sentryEchoes: true });
        expect(sanitizeModeSettings({ unmasked: 'x', sentryEchoes: false }, DEFAULT_MODE_SETTINGS))
            .toEqual({ unmasked: false, sentryEchoes: false });
    });

    it('a save from before #139 keeps its Hardcore choice; Sentry Echoes takes the new default', () => {
        expect(sanitizeModeSettings({ hardcore: false, sentryEchoes: false }, DEFAULT_MODE_SETTINGS))
            .toEqual({ unmasked: true, sentryEchoes: true });
        expect(sanitizeModeSettings({ hardcore: true, sentryEchoes: false }, DEFAULT_MODE_SETTINGS))
            .toEqual({ unmasked: false, sentryEchoes: true });
        expect(sanitizeModeSettings({ hardcore: false }, DEFAULT_MODE_SETTINGS)).toEqual({ unmasked: true, sentryEchoes: true });
    });

    it('once a save has `unmasked`, a leftover `hardcore` field is ignored', () => {
        expect(sanitizeModeSettings({ hardcore: false, unmasked: false, sentryEchoes: false }, DEFAULT_MODE_SETTINGS))
            .toEqual({ unmasked: false, sentryEchoes: false });
    });
});

describe('ModeSettings', () => {
    it('reads the stored value', () => {
        expect(new ModeSettings(memoryStore({ ...DEFAULT_MODE_SETTINGS, unmasked: true }).store).masked).toBe(false);
        expect(new ModeSettings(memoryStore().store).masked).toBe(true);
    });

    it('persists a change and notifies once with the new settings', () => {
        const mem = memoryStore();
        const settings = new ModeSettings(mem.store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.unmasked));

        settings.set('unmasked', true);
        expect(settings.masked).toBe(false);
        expect(mem.data().unmasked).toBe(true);
        expect(seen).toEqual([true]);
    });

    it('does not write or notify when the value is unchanged', () => {
        const mem = memoryStore();
        const settings = new ModeSettings(mem.store);
        let calls = 0;
        settings.onChange(() => calls++);

        settings.set('unmasked', false);
        settings.set('sentryEchoes', true);
        expect(mem.writes()).toBe(0);
        expect(calls).toBe(0);
    });

    it('toggleMasked flips and returns the new value', () => {
        const settings = new ModeSettings(memoryStore().store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.unmasked));
        expect(settings.toggleMasked()).toBe(false);
        expect(settings.toggleMasked()).toBe(true);
        expect(seen).toEqual([true, false]);
    });

    it('generic flag accessors read, persist and notify', () => {
        const mem = memoryStore();
        const settings = new ModeSettings(mem.store);
        const seen: boolean[] = [];
        settings.onChange(s => seen.push(s.unmasked));

        expect(settings.isOn('unmasked')).toBe(false);
        expect(settings.activeFlags(['unmasked', 'sentryEchoes'])).toEqual(['sentryEchoes']);
        settings.set('unmasked', true);
        expect(settings.isOn('unmasked')).toBe(true);
        expect(mem.data().unmasked).toBe(true);
        expect(settings.activeFlags(['unmasked', 'sentryEchoes'])).toEqual(['unmasked', 'sentryEchoes']);

        settings.set('unmasked', true); // Unchanged: no write, no event
        expect(mem.writes()).toBe(1);
        expect(seen).toEqual([true]);
    });

    it('changedFromDefaults lights the Modes dot only off the defaults (Sentry Echoes is on out of the box)', () => {
        const settings = new ModeSettings(memoryStore().store);
        const flags = ['unmasked', 'sentryEchoes'] as const;
        expect(settings.changedFromDefaults(flags)).toBe(false);
        settings.set('sentryEchoes', false);
        expect(settings.changedFromDefaults(flags)).toBe(true);
        settings.set('sentryEchoes', true);
        settings.set('unmasked', true);
        expect(settings.changedFromDefaults(flags)).toBe(true);
    });

    it('stops notifying after unsubscribe', () => {
        const settings = new ModeSettings(memoryStore().store);
        let calls = 0;
        const off = settings.onChange(() => calls++);
        settings.toggleMasked();
        off();
        settings.toggleMasked();
        expect(calls).toBe(1);
    });
});
