import type { SeenStore } from '../core/CoachRules.ts';

/**
 * Persisted onboarding state (#256): whether the practice rooms were ever finished (a first-time player may be sent
 * through them, `OnboardingConfig.requirePracticeFirst`) and which tips the `Coach` has already shown on this device.
 *
 * Pure module (no `window`): the store is injected, a `SafeStorage` under `ONBOARDING_KEY` in the game.
 */
export interface OnboardingData {
    practiceDone: boolean;
    /** `CoachRules` keys already said (`tag:Torch`, `moment:sting`, `note:2`). */
    seen: string[];
}

export interface OnboardingStore {
    get(): Readonly<OnboardingData>;
    update(patch: Partial<OnboardingData>): void;
}

export const ONBOARDING_KEY = 'pjx-echoes:onboarding:v1';

export const DEFAULT_ONBOARDING: Readonly<OnboardingData> = Object.freeze({ practiceDone: false, seen: [] });

/** Longest key kept, and the most keys (a corrupt or hostile save can't grow without bound). */
const MAX_KEY = 40;
const MAX_KEYS = 64;

export function sanitizeOnboarding(raw: unknown, defaults: Readonly<OnboardingData>): OnboardingData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const seen = Array.isArray(r.seen)
        ? [...new Set(r.seen.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length <= MAX_KEY))].slice(0, MAX_KEYS)
        : [...defaults.seen];
    return { practiceDone: typeof r.practiceDone === 'boolean' ? r.practiceDone : defaults.practiceDone, seen };
}

export class OnboardingProgress {
    constructor(private readonly store: OnboardingStore) {}

    get practiceDone(): boolean {
        return this.store.get().practiceDone;
    }

    markPracticeDone(): void {
        if (!this.practiceDone) this.store.update({ practiceDone: true });
    }

    /** The tips already shown, saved as they are said. */
    seenStore(): SeenStore {
        return {
            has: key => this.store.get().seen.includes(key),
            add: key => {
                const seen = this.store.get().seen;
                if (!seen.includes(key) && seen.length < MAX_KEYS) this.store.update({ seen: [...seen, key] });
            },
        };
    }
}
