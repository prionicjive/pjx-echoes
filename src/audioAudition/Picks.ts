// Sound audition (#211): the owner's picks and notes, kept in localStorage and copied out as text. Pure.
import type { SfxName } from '../config/AudioConfig';
import type { VariantId } from './Variants';

export interface Picks {
    pick: Partial<Record<SfxName, VariantId>>;
    note: Partial<Record<SfxName, string>>;
}

const VARIANT_IDS: readonly VariantId[] = ['current', 'retuned', 'sonar', 'crystal', 'analog'];

/** Reads saved picks, dropping unknown sounds, unknown variants and non-string notes. Never throws. */
export function parsePicks(raw: string | null, names: readonly SfxName[]): Picks {
    const out: Picks = { pick: {}, note: {} };
    if (!raw) return out;
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        return out;
    }
    if (!data || typeof data !== 'object') return out;
    const { pick, note } = data as { pick?: Record<string, unknown>; note?: Record<string, unknown> };
    for (const name of names) {
        const p = pick?.[name];
        if (typeof p === 'string' && (VARIANT_IDS as readonly string[]).includes(p)) out.pick[name] = p as VariantId;
        const n = note?.[name];
        if (typeof n === 'string' && n.trim()) out.note[name] = n;
    }
    return out;
}

/** The text the Copy button puts on the clipboard: one line per sound, in page order. */
export function formatPicks(picks: Picks, names: readonly SfxName[], labelOf: (id: VariantId) => string, key: string): string {
    const lines = [`Echoes sound picks (#211), key ${key}`];
    for (const name of names) {
        const p = picks.pick[name];
        const note = picks.note[name]?.trim();
        lines.push(`${name}: ${p ? labelOf(p) : '(no pick)'}${note ? ` (${note})` : ''}`);
    }
    return lines.join('\n');
}
