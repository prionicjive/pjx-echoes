import { Emitter, type Unsubscribe } from '../core/Emitter.ts';

/**
 * Persisted control schemes per device (FEEL-5, #142), under their own key: never in `ModeSettingsData`, whose
 * booleans map 1:1 to Modes rows. The intro's Modes drawer shows them in a Controls section (`ModesDrawer`).
 * Touch has no scheme: it keeps the instant direction change and one finger (O-1).
 *
 * Pure module (no `window`): the store is injected, a `SafeStorage` under `CONTROL_SETTINGS_KEY` in the game.
 */
export interface ControlSettingsData {
    /** Gamepad thrust scheme: the stick only aims, A thrusts along it (no aim, no thrust: the ball coasts). */
    padThrust: boolean;
    /** Mouse follow scheme: the ball follows the cursor with no button held (hold-to-steer off). */
    mouseFollow: boolean;
}

export type ControlFlag = keyof ControlSettingsData;

export interface ControlSettingsStore {
    get(): Readonly<ControlSettingsData>;
    update(patch: Partial<ControlSettingsData>): void;
}

export const CONTROL_SETTINGS_KEY = 'pjx-echoes:controls:v1';

/** A fresh install keeps the existing schemes on both devices. */
export const DEFAULT_CONTROL_SETTINGS: Readonly<ControlSettingsData> = Object.freeze({ padThrust: false, mouseFollow: false });

/** Whatever was parsed from disk -> valid settings (unknown or mistyped fields fall back to the defaults). */
export function sanitizeControlSettings(raw: unknown, defaults: Readonly<ControlSettingsData>): ControlSettingsData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const flag = (key: ControlFlag) => (typeof r[key] === 'boolean' ? r[key] as boolean : defaults[key]);
    return { padThrust: flag('padThrust'), mouseFollow: flag('mouseFollow') };
}

export class ControlSettings {
    private readonly changed = new Emitter<Readonly<ControlSettingsData>>();

    constructor(private readonly store: ControlSettingsStore) {}

    isOn(flag: ControlFlag): boolean {
        return this.store.get()[flag];
    }

    /** Persists and notifies; a no-op (no write, no event) when unchanged. */
    set(flag: ControlFlag, on: boolean): void {
        if (this.isOn(flag) === on) return;
        this.store.update({ [flag]: on });
        this.changed.emit(this.store.get());
    }

    onChange(listener: (settings: Readonly<ControlSettingsData>) => void): Unsubscribe {
        return this.changed.on(listener);
    }
}
