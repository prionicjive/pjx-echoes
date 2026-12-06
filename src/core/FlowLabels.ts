import { Config } from '../config/Config.ts';
import type { DepthSummary } from '../utils/DepthScaling.ts';
import type { NextLevel } from './GameFlow.ts';

/**
 * Pure text for flow states (no PIXI / DOM): the transition card shown while entering a level and the
 * debug overlay's cave line. `depth` is the depth of the next procedural cave (levels completed + 1).
 */

/** Transition card for the level about to be entered (practice room, hand-off, or next depth). */
export function transitionCard(next: NextLevel, depth: number): { title: string; subtitle?: string } {
    const depthCard = { title: `${Config.Transition.depthLabel} ${depth}` };
    if (next.kind === 'depth') return next.handoff ? { ...depthCard, subtitle: Config.Practice.handoffSubtitle } : depthCard;

    const rooms = Config.Practice.rooms;
    return { title: `${Config.Practice.label} ${next.index + 1} / ${rooms.length}`, subtitle: rooms[next.index].subtitle };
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
        `T${c.torches} A${c.antis} S${c.sentries} K${c.stalkers} | reveal ${c.sentryTarget} | lights ${c.totalLights}`;
}
