import { Emitter, type Unsubscribe } from '../core/Emitter.ts';

/**
 * Persisted game modes / modifiers (Hardcore Mode today; the Settings / Modifiers drawer binds to this).
 *
 * Pure module (no `window` / PIXI): the store is injected. In the game it is a `SafeStorage` under
 * `MODE_SETTINGS_KEY`; tests pass an in-memory fake.
 */
export interface ModeSettingsData {
    /** LIDAR persists, everything else only shows inside the player's light (soft falloff). */
    hardcore: boolean;
}

/** What `ModeSettings` needs from its storage: `SafeStorage` satisfies it. */
export interface ModeSettingsStore {
    get(): Readonly<ModeSettingsData>;
    update(patch: Partial<ModeSettingsData>): void;
}

export const MODE_SETTINGS_KEY = 'pjx-echoes:settings:v1';

export const DEFAULT_MODE_SETTINGS: Readonly<ModeSettingsData> = Object.freeze({ hardcore: false });

/** Whatever was parsed from disk -> valid settings (unknown or mistyped fields fall back to the defaults). */
export function sanitizeModeSettings(raw: unknown, defaults: Readonly<ModeSettingsData>): ModeSettingsData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
        hardcore: typeof r.hardcore === 'boolean' ? r.hardcore : defaults.hardcore,
    };
}

export class ModeSettings {
    private readonly changed = new Emitter<Readonly<ModeSettingsData>>();

    constructor(private readonly store: ModeSettingsStore) {}

    get hardcore(): boolean {
        return this.store.get().hardcore;
    }

    /** Persists and notifies subscribers; a no-op (no write, no event) when the value is unchanged. */
    setHardcore(on: boolean): void {
        if (this.hardcore === on) return;
        this.store.update({ hardcore: on });
        this.changed.emit(this.store.get());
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
