import { Emitter, type Unsubscribe } from '../core/Emitter.ts';

/**
 * Persisted game modes / modifiers (the intro's Modes drawer, `ModesDrawer`, binds to this).
 *
 * Default play is masked (L-1, #139): entities show only inside the player's light, LIDAR and map reveals stay
 * unmasked, and every cave starts at `HardcoreConfig.startZoom`. `unmasked` opts back into the old open view;
 * `wander` is the pressure-free Wander Mode (PLAY-1).
 *
 * Pure module (no `window` / PIXI): the store is injected. In the game it is a `SafeStorage` under
 * `MODE_SETTINGS_KEY`; tests pass an in-memory fake.
 */
export interface ModeSettingsData {
    /** Full Sight: every lit area shows, not only the player's light; the zoom carries over between caves. */
    unmasked: boolean;
    /** Sentry Echoes: a Sentry's wall hit lights that wall for a moment (`EdgeRevealLayer`). */
    sentryEchoes: boolean;
    /** Wander Mode (PLAY-1, #139): no Stalkers, no light fade, no zoom-in at each cave. Nothing can put the light out. */
    wander: boolean;
}

/** A boolean mode / modifier: one Modes drawer row each (`IntroConfig.modes`). */
export type ModeFlag = keyof ModeSettingsData;

/** What `ModeSettings` needs from its storage: `SafeStorage` satisfies it. */
export interface ModeSettingsStore {
    get(): Readonly<ModeSettingsData>;
    update(patch: Partial<ModeSettingsData>): void;
}

export const MODE_SETTINGS_KEY = 'pjx-echoes:settings:v1';

/** A fresh install: masked play with Sentry Echoes on (L-1, PLAY-2). */
export const DEFAULT_MODE_SETTINGS: Readonly<ModeSettingsData> = Object.freeze({ unmasked: false, sentryEchoes: true, wander: false });

/**
 * Whatever was parsed from disk -> valid settings (unknown or mistyped fields fall back to the defaults).
 *
 * A save from before #139 has `hardcore` and no `unmasked`. Nothing is saved until a player flips a switch, so it
 * holds a choice they made: Hardcore off keeps them unmasked, Hardcore on keeps them masked. Those saves always
 * wrote both flags, so their `sentryEchoes` may be the old default rather than a choice: it takes the new default.
 */
export function sanitizeModeSettings(raw: unknown, defaults: Readonly<ModeSettingsData>): ModeSettingsData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const flag = (key: ModeFlag) => (typeof r[key] === 'boolean' ? r[key] as boolean : defaults[key]);
    if (!('unmasked' in r) && typeof r.hardcore === 'boolean') {
        return { unmasked: !r.hardcore, sentryEchoes: defaults.sentryEchoes, wander: defaults.wander };
    }
    return {
        unmasked: flag('unmasked'),
        sentryEchoes: flag('sentryEchoes'),
        wander: flag('wander'),
    };
}

export class ModeSettings {
    private readonly changed = new Emitter<Readonly<ModeSettingsData>>();
    /** A shared link's modes (`parseVisitParams`), over the saved ones for this visit; never written to the store. */
    private readonly visit: Partial<ModeSettingsData>;

    constructor(private readonly store: ModeSettingsStore, visit: Readonly<Partial<ModeSettingsData>> = {}) {
        this.visit = { ...visit };
    }

    /** Masked play (the default): entities only inside the player's light (`MaskingSystem`). */
    get masked(): boolean {
        return !this.isOn('unmasked');
    }

    /** Wander Mode: no Stalkers spawn and the light never fades (`World.buildLevel`). */
    get wander(): boolean {
        return this.isOn('wander');
    }

    /** Every cave starts at `HardcoreConfig.startZoom`: masked play, unless Wander Mode keeps the normal zoom. */
    get zoomsIn(): boolean {
        return this.masked && !this.wander;
    }

    isOn(flag: ModeFlag): boolean {
        return this.visit[flag] ?? this.store.get()[flag];
    }

    /**
     * Persists and notifies subscribers; a no-op (no write, no event) when the value is unchanged. The player's choice
     * replaces a shared link's value for that flag; the link's other flags stay unsaved.
     */
    set(flag: ModeFlag, on: boolean): void {
        if (this.isOn(flag) === on) return;
        delete this.visit[flag];
        this.store.update({ [flag]: on });
        this.changed.emit({ ...this.store.get(), ...this.visit });
    }

    /** The given flags that are on, in their order (the Modes button's active dot and label). */
    activeFlags(flags: readonly ModeFlag[]): ModeFlag[] {
        return flags.filter(flag => this.isOn(flag));
    }

    /** True when any of the given flags differs from `DEFAULT_MODE_SETTINGS` (the Modes button's active dot). */
    changedFromDefaults(flags: readonly ModeFlag[]): boolean {
        return flags.some(flag => this.isOn(flag) !== DEFAULT_MODE_SETTINGS[flag]);
    }

    /** Flips masked play (the `?debug` Masked button) and returns the new value. */
    toggleMasked(): boolean {
        this.set('unmasked', this.masked);
        return this.masked;
    }

    /** Called after every actual change, with the new settings. */
    onChange(listener: (settings: Readonly<ModeSettingsData>) => void): Unsubscribe {
        return this.changed.on(listener);
    }
}
