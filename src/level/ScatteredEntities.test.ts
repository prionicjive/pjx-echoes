import { describe, expect, it } from 'vitest';
import { EntityType } from '../entities/types';
import { parseAsciiRoom } from './AsciiRoom';
import { spawnListFromSkeleton } from './EntitySpawn';
import { FIXED_GLYPHS, SCATTERED_ENTITIES, emptyScatteredPositions } from './ScatteredEntities';

describe('SCATTERED_ENTITIES (AGENT-2: one row per scattered entity)', () => {
    it('rows name distinct entity types, skeleton lists and glyphs, none clashing with AsciiRoom\'s own', () => {
        const types = SCATTERED_ENTITIES.map(r => r.type);
        const keys = SCATTERED_ENTITIES.map(r => r.skeletonKey);
        const glyphs = SCATTERED_ENTITIES.map(r => r.glyph);
        for (const t of types) expect(Object.values(EntityType)).toContain(t);
        expect(new Set(types).size).toBe(types.length);
        expect(new Set(keys).size).toBe(keys.length);
        expect(new Set([...glyphs, ...FIXED_GLYPHS]).size).toBe(glyphs.length + FIXED_GLYPHS.length);
        for (const g of glyphs) expect(g).toHaveLength(1);
    });

    it('keeps the spawn order torches, Sentries, Stalkers (z-order, light order and every golden depend on it)', () => {
        expect(SCATTERED_ENTITIES.map(r => r.type)).toEqual(['Torch', 'Sentry', 'Stalker']);
        expect(Object.keys(emptyScatteredPositions())).toEqual(['torchPositions', 'sentryPositions', 'stalkerPositions']);
    });

    it('every row round-trips: its glyph in a practice room spawns its type', () => {
        const row = '#P' + SCATTERED_ENTITIES.map(r => r.glyph).join('') + '#';
        const { skeleton } = parseAsciiRoom([row], 0);
        const spawned = spawnListFromSkeleton(skeleton).map(s => s.type);
        expect(spawned).toEqual([...SCATTERED_ENTITIES.map(r => r.type), 'Player']);
    });
});
