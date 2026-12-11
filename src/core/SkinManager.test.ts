import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config.ts';
import { sanitizeSave, type SaveData } from './SkinManager.ts';

const defaults: SaveData = { activeSkinId: Config.Skins.defaultSkinId, levelsCompleted: 0, lastSeed: null };

describe('sanitizeSave (#178: Cool Cyan is the one loadout)', () => {
    it('Cool Cyan is the only preset and the default', () => {
        expect(Config.Skins.presets.map(p => p.id)).toEqual(['cool-cyan']);
        expect(Config.Skins.defaultSkinId).toBe('cool-cyan');
    });

    it('moves a returning Ember player to Cool Cyan and keeps their progress', () => {
        expect(sanitizeSave({ activeSkinId: 'ember', levelsCompleted: 4, lastSeed: 'abc' }, defaults))
            .toEqual({ activeSkinId: 'cool-cyan', levelsCompleted: 4, lastSeed: 'abc' });
    });

    it('keeps a Cool Cyan save as it is', () => {
        expect(sanitizeSave({ activeSkinId: 'cool-cyan', levelsCompleted: 2, lastSeed: null }, defaults))
            .toEqual({ activeSkinId: 'cool-cyan', levelsCompleted: 2, lastSeed: null });
    });
});
