/**
 * Persisted run progress: caves completed (the next procedural cave's depth is this + 1) and the last cave's seed.
 *
 * Split from the skin save (ARCH-6, #155): until then `SkinManager` stored both under `LEGACY_SAVE_KEY`. A device
 * with no progress save yet migrates from that key once (`SafeStorage`'s `legacyKey`); `sanitizeProgress` reads the
 * old shape as it is, since the fields kept their names.
 *
 * Pure module (no `window` / PIXI): the store is injected. In the game it is a `SafeStorage` under
 * `SAVE_PROGRESS_KEY` (`World.saveProgress`); tests pass an in-memory fake.
 */
export interface SaveProgressData {
    levelsCompleted: number;
    lastSeed: string | null;
}

/** What `SaveProgress` needs from its storage: `SafeStorage` satisfies it. */
export interface SaveProgressStore {
    get(): Readonly<SaveProgressData>;
    update(patch: Partial<SaveProgressData>): void;
}

export const SAVE_PROGRESS_KEY = 'pjx-echoes:progress:v1';
/** The pre-#155 combined skin + progress save (`SkinManager` still owns it for the skin). */
export const LEGACY_SAVE_KEY = 'pjx-echoes:save:v1';

export const DEFAULT_SAVE_PROGRESS: Readonly<SaveProgressData> = Object.freeze({ levelsCompleted: 0, lastSeed: null });

/** Whatever was parsed from disk (this key's save or the legacy combined one) -> valid progress. */
export function sanitizeProgress(raw: unknown, defaults: Readonly<SaveProgressData>): SaveProgressData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const n = r.levelsCompleted;
    return {
        levelsCompleted: typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : defaults.levelsCompleted,
        lastSeed: typeof r.lastSeed === 'string' ? r.lastSeed : defaults.lastSeed,
    };
}

export class SaveProgress {
    constructor(private readonly store: SaveProgressStore) {}

    getLevelsCompleted(): number {
        return this.store.get().levelsCompleted;
    }

    /** Depth of the next procedural cave (caves completed + 1). */
    nextDepth(): number {
        return this.getLevelsCompleted() + 1;
    }

    recordLevelCompleted(): void {
        this.store.update({ levelsCompleted: this.getLevelsCompleted() + 1 });
    }

    getLastSeed(): string | null {
        return this.store.get().lastSeed;
    }

    setLastSeed(seed: string): void {
        this.store.update({ lastSeed: seed });
    }
}
