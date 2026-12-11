/**
 * Entities scattered over a cave as plain points (no groups, no props): one row each (AGENT-2, #155). A row gives
 * the `LevelSkeleton` list the positions live in (the skeleton's type is derived from this table, so a new row
 * makes `tsc` ask `LevelBlueprint` for its draw), the practice-room glyph (`AsciiRoom`), and, by its place in the
 * table, the spawn order (`spawnListFromSkeleton`: sprite z-order and light registration order).
 *
 * Pure (no PIXI / Planck).
 */
import type { EntityType } from '../entities/types';
import type { Point } from '../utils/types';

interface ScatteredRow {
    readonly type: EntityType;
    /** The `LevelSkeleton` field holding the positions (tile top-left, meters). */
    readonly skeletonKey: string;
    /** One character in practice-room rows (`PracticeConfig`); unique, and not one `AsciiRoom` already uses. */
    readonly glyph: string;
}

export const SCATTERED_ENTITIES = [
    { type: 'Torch', skeletonKey: 'torchPositions', glyph: 'T' },
    { type: 'Sentry', skeletonKey: 'sentryPositions', glyph: 'S' },
    { type: 'Stalker', skeletonKey: 'stalkerPositions', glyph: 'K' },
] as const satisfies readonly ScatteredRow[];

/** Practice-room glyphs `AsciiRoom` reads itself: walls, floor, the player spawn and the exit group. */
export const FIXED_GLYPHS = ['#', '.', 'P', 'E', 's', 'G'] as const;

export type ScatteredEntity = (typeof SCATTERED_ENTITIES)[number];
export type ScatteredType = ScatteredEntity['type'];
export type ScatteredKey = ScatteredEntity['skeletonKey'];

/** The skeleton's scattered lists: one `Point[]` per table row. */
export type ScatteredPositions = { [K in ScatteredKey]: Point[] };

/** Empty lists for every row (a skeleton being filled, e.g. a practice room). */
export function emptyScatteredPositions(): ScatteredPositions {
    const out = {} as ScatteredPositions;
    for (const row of SCATTERED_ENTITIES) out[row.skeletonKey] = [];
    return out;
}

/** The row a practice-room glyph names, or undefined. */
export function scatteredByGlyph(glyph: string): ScatteredEntity | undefined {
    return SCATTERED_ENTITIES.find(row => row.glyph === glyph);
}
