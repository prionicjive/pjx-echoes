import { Config } from '../config/Config.ts';
import type { DepthSummary } from '../utils/DepthScaling.ts';
import type { NextLevel } from './GameFlow.ts';

/**
 * Pure text for flow states (no PIXI / DOM): the transition card shown while entering a level and the
 * debug overlay's cave line. `depth` is the depth of the next procedural cave (levels completed + 1).
 */

/** `PRACTICE n / total` for a 0-based room index. */
function practiceLabel(index: number): string {
    return `${Config.Practice.label} ${index + 1} / ${Config.Practice.rooms.length}`;
}

/**
 * Transition card for the level about to be entered: the next depth with `quote` (a positive aphorism) under it, the
 * practice hand-off with its fixed subtitle, or a practice room with its own (the aphorism if it has none).
 */
export function transitionCard(next: NextLevel, depth: number, quote: string): { title: string; subtitle: string } {
    const title = `${Config.Transition.depthLabel} ${depth}`;
    if (next.kind === 'depth') return { title, subtitle: next.handoff ? Config.Practice.handoffSubtitle : quote };
    return { title: practiceLabel(next.index), subtitle: Config.Practice.rooms[next.index].subtitle ?? quote };
}

/**
 * Card for a light-out restart of `level` (the cave being rebuilt): no title, the `quote` (a negative aphorism), and
 * the cave under it. `depth` is that cave's depth (`World.getDepth()`, so a `?debug&depth=` cave shows its own).
 */
export function restartCard(level: NextLevel, depth: number, quote: string): { title: string; quote: string; subtitle: string } {
    const subtitle = level.kind === 'practice' ? practiceLabel(level.index) : `${Config.Transition.depthLabel} ${depth}`;
    return { title: '', quote, subtitle };
}

/** Debug overlay line: the active cave's depth, resolved size and entity counts (or the practice room). */
export function caveDebugLine(
    summary: DepthSummary | null,
    practice: { index: number; total: number } | null,
    depth: number
): string {
    const c = summary;
    if (!c) return practice ? `Practice ${practice.index + 1}/${practice.total} (next depth ${depth})` : 'Cave: n/a';
    return `Depth ${c.depth} | Cave ${c.width}x${c.height} | open ${c.percentOpen} | exits ${c.numExits} | ` +
        `T${c.torches} S${c.sentries} K${c.stalkers} | reveal ${c.sentryTarget} | lights ${c.totalLights}`;
}
