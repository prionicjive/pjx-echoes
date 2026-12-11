import { describe, expect, it } from 'vitest';
import { EntityType } from '../entities/types';
import { parseLookFor } from './EntityLooks';
import sentry from './entities/sentry.json';
import nebula from './entities/sentry.nebula.json';
import shard from './entities/sentry.shard.json';
import voidLook from './entities/sentry.void.json';
import watcher from './entities/sentry.watcher.json';
import maw from './entities/sentry.maw.json';
import { DEFAULT_SENTRY_LOOK, SENTRY_LOOK_NAMES } from './SentryLookNames';

// #187: every Sentry look file parses, and its body is the silhouette the player sees (inside the sprite, filling it)
const FILES = { default: sentry, nebula, shard, void: voidLook, watcher, maw } as const;

describe('Sentry look files (#187)', () => {
    it('one file per look name; sentry.json is the default look', () => {
        expect(Object.keys(FILES).sort()).toEqual([...SENTRY_LOOK_NAMES].sort());
        expect(FILES[DEFAULT_SENTRY_LOOK]).toBe(sentry);
    });

    it.each(Object.entries(FILES))('%s: parses, and its collision shape fills its sprite without spilling past it', (name, raw) => {
        const look = parseLookFor(EntityType.Sentry, raw, `sentry ${name}`);
        const half = Math.min(look.sprite.width, look.sprite.height) / 2;
        let reach = 0;
        for (const s of look.body.shapes) {
            if (s.shape === 'circle') reach = Math.max(reach, s.radius + Math.hypot(s.x ?? 0, s.y ?? 0));
            else if (s.shape === 'polygon') for (const [x, y] of s.points) reach = Math.max(reach, Math.hypot(x, y));
            else throw new Error('Sentry looks use circles and polygons');
        }
        expect(reach).toBeLessThanOrEqual(half);
        expect(reach).toBeGreaterThan(half * 0.8);
        expect(look.particleEffect).toBeTruthy();
        expect(look.light).toBeTruthy();
    });
});
