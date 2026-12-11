import { describe, expect, it } from 'vitest';
import { EntityType } from '../entities/types';
import { parseLookFor } from './EntityLooks';
import stalker from './entities/stalker.json';
import maw from './entities/stalker.maw.json';
import original from './entities/stalker.default.json';
import watcher from './entities/stalker.watcher.json';
import { DEFAULT_STALKER_LOOK, STALKER_LOOK_NAMES } from './StalkerLookNames';
import { StalkerConfig } from './StalkerConfig';
import sheet from '../../public/assets/spritesheets/sprites.json';

// Every Stalker look file parses, stays lightless (CLAUDE.md: a dark hunter) and keeps the default's body, so a look
// never changes how it moves, collides or is hit by LIDAR (`Config.Stalker.radius`)
const FILES = { void: stalker, default: original, watcher, maw } as const;

describe('Stalker look files', () => {
    it('one file per look name; stalker.json is the look normal play uses (Void)', () => {
        expect(Object.keys(FILES).sort()).toEqual([...STALKER_LOOK_NAMES].sort());
        expect(FILES[DEFAULT_STALKER_LOOK]).toBe(stalker);
    });

    it.each(Object.entries(FILES))('%s: parses, no light, same body as stalker.json', (name, raw) => {
        const look = parseLookFor(EntityType.Stalker, raw, `stalker ${name}`);
        const base = parseLookFor(EntityType.Stalker, stalker);
        expect(look.light).toBeFalsy();
        expect(Object.keys(sheet.frames)).toContain(look.sprite.texture);
        expect(look.body).toEqual(base.body);
        expect(look.body.shapes).toEqual([expect.objectContaining({ shape: 'circle', radius: StalkerConfig.radius })]);
        // the body fits inside what the player sees
        expect(StalkerConfig.radius).toBeLessThanOrEqual(Math.min(look.sprite.width, look.sprite.height) / 2);
    });
});
