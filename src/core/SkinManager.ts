import { Config } from '../config/Config';
import type { SkinPreset } from '../config/SkinsConfig';
import { LEGACY_SAVE_KEY } from '../storage/SaveProgress';
import { SafeStorage } from '../storage/SafeStorage';

export interface SaveData {
    activeSkinId: string;
}

/** The skin save. Before #155 it also held the run progress, which now lives in `SaveProgress` (migrated from here). */
const SAVE_KEY = LEGACY_SAVE_KEY;

const DEFAULT_SAVE: SaveData = {
    activeSkinId: Config.Skins.defaultSkinId,
};

/**
 * Pure: a save naming a skin that no longer exists (every one but Cool Cyan since #178) loads as the default. Old
 * progress fields are dropped here; `SaveProgress` migrated them from this key on its first load.
 */
export function sanitizeSave(raw: unknown, defaults: SaveData): SaveData {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const knownSkin = Config.Skins.presets.some(p => p.id === r.activeSkinId);
    return {
        activeSkinId: knownSkin ? (r.activeSkinId as string) : defaults.activeSkinId,
    };
}

type SkinListener = (skin: SkinPreset) => void;

/**
 * Global registry for the active cosmetic skin (run progress is `SaveProgress`, ARCH-6)
 * (matches the LightManager / ParticleEffectManager singleton pattern).
 * Entities read the active skin when they are built; World subscribes to live changes.
 */
export class SkinManager {
    static readonly instance = new SkinManager();

    private readonly storage = new SafeStorage<SaveData>(SAVE_KEY, DEFAULT_SAVE, sanitizeSave);
    private readonly listeners = new Set<SkinListener>();

    getActiveSkin(): SkinPreset {
        const presets = Config.Skins.presets;
        return presets.find(p => p.id === this.storage.get().activeSkinId) ?? presets[0];
    }

    /** Kept for the customization screen (#179): nothing calls it since the picker went (#178). */
    setSkin(id: string): SkinPreset {
        const skin = Config.Skins.presets.find(p => p.id === id) ?? this.getActiveSkin();
        this.storage.update({ activeSkinId: skin.id });
        this.listeners.forEach(listener => listener(skin));
        return skin;
    }

    /** Subscribe to skin changes. Returns an unsubscribe function. */
    onSkinChanged(listener: SkinListener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

}
