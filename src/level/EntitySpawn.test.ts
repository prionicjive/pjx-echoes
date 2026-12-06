import { describe, expect, it } from 'vitest';
import { PracticeConfig } from '../config/PracticeConfig';
import { EntityType } from '../entities/types';
import { buildCave, buildPracticeRoom } from '../testing/caves';
import { spawnListFromSkeleton } from './EntitySpawn';
import type { LevelSkeleton } from './LevelSkeleton';

const typesOf = (skeleton: LevelSkeleton) => spawnListFromSkeleton(skeleton).map(s => s.type);

describe('spawnListFromSkeleton', () => {
    const skeleton: LevelSkeleton = {
        dimensions: { width: 10, height: 10 },
        playerSpawnPosition: { x: 1, y: 1 },
        exitGroups: [
            { id: 0, exitPosition: { x: 8, y: 8 }, gatesPositions: [{ x: 7, y: 8 }, { x: 7, y: 7 }], switchPosition: { x: 2, y: 5 }, color: 0xff0000 },
            { id: 1, exitPosition: { x: 8, y: 1 }, gatesPositions: [], color: 0x00ff00 }, // ungated
        ],
        torchPositions: [{ x: 3, y: 3 }],
        antiPositions: [{ x: 4, y: 4 }, { x: 4, y: 5 }],
        sentryPositions: [{ x: 5, y: 5 }],
        stalkerPositions: [{ x: 6, y: 2 }],
    };

    it('lists entities in creation order (exit groups, torches, antis, Sentries, Stalkers, player last)', () => {
        expect(spawnListFromSkeleton(skeleton)).toEqual([
            { type: 'Exit', position: { x: 8, y: 8 }, props: { groupId: 0 } },
            { type: 'Gate', position: { x: 7, y: 8 }, props: { groupId: 0, color: 0xff0000 } },
            { type: 'Gate', position: { x: 7, y: 7 }, props: { groupId: 0, color: 0xff0000 } },
            { type: 'Switch', position: { x: 2, y: 5 }, props: { groupId: 0, color: 0xff0000 } },
            { type: 'Exit', position: { x: 8, y: 1 }, props: { groupId: 1 } },
            { type: 'Torch', position: { x: 3, y: 3 }, props: {} },
            { type: 'Anti', position: { x: 4, y: 4 }, props: {} },
            { type: 'Anti', position: { x: 4, y: 5 }, props: {} },
            { type: 'Sentry', position: { x: 5, y: 5 }, props: {} },
            { type: 'Stalker', position: { x: 6, y: 2 }, props: {} },
            { type: 'Player', position: { x: 1, y: 1 }, props: {} },
        ]);
    });

    it('copies positions instead of sharing the skeleton points', () => {
        const list = spawnListFromSkeleton(skeleton);
        expect(list.at(-1)!.position).not.toBe(skeleton.playerSpawnPosition);
        expect(list[0].position).not.toBe(skeleton.exitGroups[0].exitPosition);
    });

    it('matches the skeleton counts for the Practice rooms and a Depth 1 cave', () => {
        const caves = [
            ...PracticeConfig.rooms.map((_, i) => buildPracticeRoom(i).skeleton),
            buildCave('spawn-list', 1).skeleton,
            buildCave('spawn-list', 6).skeleton,
        ];
        for (const s of caves) {
            const types = typesOf(s);
            const count = (t: string) => types.filter(x => x === t).length;
            expect(count(EntityType.Player)).toBe(1);
            expect(types.at(-1)).toBe(EntityType.Player);
            expect(count(EntityType.Exit)).toBe(s.exitGroups.length);
            expect(count(EntityType.Gate)).toBe(s.exitGroups.reduce((n, g) => n + g.gatesPositions.length, 0));
            expect(count(EntityType.Switch)).toBe(s.exitGroups.filter(g => g.switchPosition).length);
            expect(count(EntityType.Torch)).toBe(s.torchPositions.length);
            expect(count(EntityType.Anti)).toBe(s.antiPositions.length);
            expect(count(EntityType.Sentry)).toBe(s.sentryPositions.length);
            expect(count(EntityType.Stalker)).toBe(s.stalkerPositions.length);
        }
    });

    it('spawns no Switch for the ungated Practice Room 1', () => {
        expect(typesOf(buildPracticeRoom(0).skeleton)).not.toContain(EntityType.Switch);
    });
});
