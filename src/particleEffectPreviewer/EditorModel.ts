/**
 * The particle editor's model (#192): reads and writes one property's track in a `ParticleOptionsData` without
 * caring whether the file holds a curve or the older start / end pair. Pure (tests in `EditorModel.test.ts`).
 *
 * Every edit returns new objects and never mutates (`resolveCurve` caches built curves by array identity).
 * A pair stays a pair while it is still a straight line from t 0 to t 1, so the files that the game's code tweaks by
 * pair (the player trail's skin colours) keep their shape; anything else becomes a curve, which carries the pair's
 * start variance over as its own.
 */

import type { ColorKeyData, CurveKeyData, CurveProp, ParticleOptionsData, VarianceData } from '../particles/ParticleEffectData';

type Opts = ParticleOptionsData;
type Mutable = Record<string, unknown>;

interface PairInfo { start: string; end: string; startVar: string; endVar: string; curveVar: string }

/** The start / end pair each curve replaces (rotation has none) and its variance fields. */
const PAIRS: Record<CurveProp, PairInfo | null> = {
    alpha: { start: 'startAlpha', end: 'endAlpha', startVar: 'startAlphaVariance', endVar: 'endAlphaVariance', curveVar: 'alphaVariance' },
    scaleX: { start: 'startScaleX', end: 'endScaleX', startVar: 'startScaleXVariance', endVar: 'endScaleXVariance', curveVar: 'scaleVariance' },
    scaleY: { start: 'startScaleY', end: 'endScaleY', startVar: 'startScaleYVariance', endVar: 'endScaleYVariance', curveVar: 'scaleVariance' },
    speed: { start: 'startSpeed', end: 'endSpeed', startVar: 'startSpeedVariance', endVar: 'endSpeedVariance', curveVar: 'speedVariance' },
    rotation: null,
};

/** A property's value when the file leaves it out (`ParticleEffect`'s defaults). */
const TRACK_DEFAULTS: Record<CurveProp, number> = { alpha: 1, scaleX: 1, scaleY: 1, speed: 0, rotation: 0 };

export interface Track<K> {
    keys: K[];
    /** How the file holds it now: a curve, a start / end pair, or nothing (the default). */
    form: 'curve' | 'pair' | 'default';
}

export function readTrack(o: Opts, prop: CurveProp): Track<CurveKeyData> {
    const curve = o[prop];
    if (curve) return { keys: curve, form: 'curve' };
    const pair = PAIRS[prop];
    const m = o as unknown as Mutable;
    if (pair && (m[pair.start] !== undefined || m[pair.end] !== undefined)) {
        const a = (m[pair.start] as number | undefined) ?? TRACK_DEFAULTS[prop];
        const b = (m[pair.end] as number | undefined) ?? a;
        return { keys: [{ t: 0, v: a }, { t: 1, v: b }], form: 'pair' };
    }
    const d = TRACK_DEFAULTS[prop];
    return { keys: [{ t: 0, v: d }, { t: 1, v: d }], form: 'default' };
}

/** A straight line from t 0 to t 1 (what a start / end pair can hold). */
function isStraight(keys: readonly { t: number; ease?: unknown }[]): boolean {
    return keys.length === 2 && keys[0].t === 0 && keys[1].t === 1 && keys[0].ease === undefined;
}

export function writeTrack(o: Opts, prop: CurveProp, keys: CurveKeyData[]): Opts {
    const out = { ...o } as unknown as Mutable;
    const pair = PAIRS[prop];
    const before = readTrack(o, prop).form;
    const sorted = [...keys].sort((a, b) => a.t - b.t);
    if (pair && before !== 'curve' && isStraight(sorted)) {
        out[pair.start] = sorted[0].v;
        out[pair.end] = sorted[1].v;
        return out as unknown as Opts;
    }
    out[prop] = sorted.map(k => ({ ...k }));
    if (pair) {
        if (out[pair.curveVar] === undefined && out[pair.startVar] !== undefined) out[pair.curveVar] = out[pair.startVar];
        delete out[pair.start];
        delete out[pair.end];
        delete out[pair.startVar];
        delete out[pair.endVar];
    }
    return out as unknown as Opts;
}

/** The variance fields that apply to a property as the file holds it now, labelled for the editor. */
export function varianceFields(o: Opts, prop: CurveProp): { field: string; label: string }[] {
    const pair = PAIRS[prop];
    if (!pair) return [{ field: 'rotationVariance', label: 'variance' }];
    if (readTrack(o, prop).form === 'curve') {
        // One scale variance multiplies both axes: shown once, on scaleX
        if (prop === 'scaleY') return [];
        return [{ field: pair.curveVar, label: prop === 'scaleX' ? 'variance (both axes)' : 'variance' }];
    }
    return [{ field: pair.startVar, label: 'start variance' }, { field: pair.endVar, label: 'end variance' }];
}

export function readTint(o: Opts): Track<ColorKeyData> {
    if (o.tint) return { keys: o.tint, form: 'curve' };
    if (o.startTint !== undefined || o.endTint !== undefined) {
        const a = o.startTint ?? '#ffffff';
        return { keys: [{ t: 0, color: a }, { t: 1, color: o.endTint ?? a }], form: 'pair' };
    }
    return { keys: [{ t: 0, color: '#ffffff' }, { t: 1, color: '#ffffff' }], form: 'default' };
}

export function writeTint(o: Opts, keys: ColorKeyData[]): Opts {
    const out: Opts = { ...o };
    const sorted = [...keys].sort((a, b) => a.t - b.t);
    if (!o.tint && isStraight(sorted)) {
        out.startTint = sorted[0].color;
        out.endTint = sorted[1].color;
        return out;
    }
    out.tint = sorted.map(k => ({ ...k }));
    if (out.tintVariance === undefined && out.startTintVariance !== undefined) out.tintVariance = out.startTintVariance;
    delete out.startTint;
    delete out.endTint;
    delete out.startTintVariance;
    delete out.endTintVariance;
    return out;
}

export function tintVarianceFields(o: Opts): { field: string; label: string }[] {
    return readTint(o).form === 'curve'
        ? [{ field: 'tintVariance', label: 'variance' }]
        : [{ field: 'startTintVariance', label: 'start variance' }, { field: 'endTintVariance', label: 'end variance' }];
}

/** Sets or clears (undefined) one field, returning a new object; empty objects are dropped so the file stays clean. */
export function setField<T extends object>(o: T, field: string, value: unknown): T {
    const out = { ...o } as Mutable;
    const empty = value === undefined || (typeof value === 'object' && value !== null && !Array.isArray(value)
        && Object.values(value).every(v => v === undefined));
    if (empty) delete out[field];
    else out[field] = value;
    return out as T;
}

/** A variance from the editor's min / max boxes (blank = left out). */
export function varianceOf(min: number | undefined, max: number | undefined, absolute: boolean): VarianceData | undefined {
    if (min === undefined && max === undefined) return undefined;
    return { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(absolute ? { absolute: true } : {}) };
}

/** Round to 4 decimals: dragged values stay short in the file. */
export function tidy(n: number): number {
    return Math.round(n * 1e4) / 1e4;
}
