import { Emitter, type Unsubscribe } from '../core/Emitter.ts';

/**
 * Persisted game modes / modifiers (Hardcore Mode today; the intro's Modes drawer, `ModesDrawer`, binds to this).
 *
 * Pure module (no `window` / PIXI): the store is injected. In the game it is a `SafeStorage` under
 * `MODE_SETTINGS_KEY`; tests pass an in-memory fake.
 */
export interface ModeSettingsData {
    /** LIDAR persists, everything else only shows inside the player's light (soft falloff). */
    hardcore: boolean;
    /** Sentry Echoes: a Sentry's wall hit lights that wall for a moment (`EdgeRevealLayer`). */
    sentryEchoes: boolean;
}

/** A boolean mode / modifier: one Modes drawer row each (`IntroConfig.modes`). */
export type ModeFlag = keyof ModeSettingsData;

/** What `ModeSettings` needs from its storage: `SafeStorage` satisfies it. */
export interface ModeSettingsStore {
    get(): Readonly<ModeSettingsData>;
    update(patch: Partial<ModeSettingsData>): void;
}

export const MODE_SETTINGS_KEY = 'pjx-echoes:settings:v1';

export const DEFAULT_MODE_SETTINGS: Readonly<ModeSettingsData> = Object.freeze({ hardcore: false, sentryEchoes: false });

/** Whatever was parsed from disk -> valid settings (unknown or mistyped fields fall back to the defaults). */
export function sanitizeModeSettings(raw: unknown, defaults: Readonly<ModeSettingsData>): ModeSettingsData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const flag = (key: ModeFlag) => (typeof r[key] === 'boolean' ? r[key] as boolean : defaults[key]);
    return {
        hardcore: flag('hardcore'),
        sentryEchoes: flag('sentryEchoes'),
    };
}

export class ModeSettings {
    private readonly changed = new Emitter<Readonly<ModeSettingsData>>();

    constructor(private readonly store: ModeSettingsStore) {}

    get hardcore(): boolean {
        return this.isOn('hardcore');
    }

    isOn(flag: ModeFlag): boolean {
        return this.store.get()[flag];
    }

    /** Persists and notifies subscribers; a no-op (no write, no event) when the value is unchanged. */
    set(flag: ModeFlag, on: boolean): void {
        if (this.isOn(flag) === on) return;
        this.store.update({ [flag]: on });
        this.changed.emit(this.store.get());
    }

    /** The given flags that are on, in their order (the Modes button's active dot and label). */
    activeFlags(flags: readonly ModeFlag[]): ModeFlag[] {
        return flags.filter(flag => this.isOn(flag));
    }

    setHardcore(on: boolean): void {
        this.set('hardcore', on);
    }

    /** Flips Hardcore Mode and returns the new value. */
    toggleHardcore(): boolean {
        this.setHardcore(!this.hardcore);
        return this.hardcore;
    }

    /** Called after every actual change, with the new settings. */
    onChange(listener: (settings: Readonly<ModeSettingsData>) => void): Unsubscribe {
        return this.changed.on(listener);
    }
}
