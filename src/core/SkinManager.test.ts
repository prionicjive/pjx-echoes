import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config.ts';
import { sanitizeSave, type SaveData } from './SkinManager.ts';

const defaults: SaveData = { activeSkinId: Config.Skins.defaultSkinId };

describe('sanitizeSave (#178: Cool Cyan is the one loadout)', () => {
    it('Cool Cyan is the only preset and the default', () => {
        expect(Config.Skins.presets.map(p => p.id)).toEqual(['cool-cyan']);
        expect(Config.Skins.defaultSkinId).toBe('cool-cyan');
    });

    it('moves a returning Ember player to Cool Cyan; progress moved to SaveProgress (ARCH-6)', () => {
        expect(sanitizeSave({ activeSkinId: 'ember', levelsCompleted: 4, lastSeed: 'abc' }, defaults))
            .toEqual({ activeSkinId: 'cool-cyan' });
    });

    it('keeps a Cool Cyan save as it is', () => {
        expect(sanitizeSave({ activeSkinId: 'cool-cyan' }, defaults)).toEqual({ activeSkinId: 'cool-cyan' });
    });
});
