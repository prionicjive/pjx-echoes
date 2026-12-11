/**
 * Particle effects as hand-editable JSON (#192): one file per effect in `src/config/particles/<Name>.json`, written by
 * the particle editor (`/particles.html`) or by hand. Pure: no PIXI, so the loader, its checks and the editor's model
 * all run in tests.
 *
 * A file holds `ParticleEffectOptions` as plain data, with three differences that keep it readable:
 * - `texture` is a particle texture's short name (`"ringSoft"`, a key of `SpritesheetConfig.Textures.Particles`);
 * - colours are `"#rrggbb"` strings (`startTint`, `endTint`, and a `tint` curve's keys);
 * - curves (`alpha`, `scaleX`, `scaleY`, `speed`, `rotation`, `tint`) are lists of keys, eases written as a preset
 *   name (`"outQuart"`) or `[x1, y1, x2, y2]` (see `Curve`, #188).
 * Sizes are literal px; the old presets that followed an entity's size were frozen at its size when they moved here.
 */

import { SpritesheetConfig } from '../config/SpritesheetConfig';
import { Ease } from './Curve';

export type ParticleTextureName = keyof typeof SpritesheetConfig.Textures.Particles;
export const PARTICLE_TEXTURES = Object.keys(SpritesheetConfig.Textures.Particles) as ParticleTextureName[];

export interface VarianceData { min?: number; max?: number; absolute?: boolean }
export interface ChannelVarianceData { r?: VarianceData; g?: VarianceData; b?: VarianceData }
export type EaseData = keyof typeof Ease | [number, number, number, number];
export interface CurveKeyData { t: number; v: number; ease?: EaseData }
export interface ColorKeyData { t: number; color: string; ease?: EaseData }

/** The curve properties, each with the start / end pair it replaces (`rotation` has none). */
export const CURVE_PROPS = ['alpha', 'scaleX', 'scaleY', 'speed', 'rotation'] as const;
export type CurveProp = (typeof CURVE_PROPS)[number];

export interface ParticleOptionsData {
    maxAge: number;
    maxAgeVariance?: VarianceData;
    alpha?: CurveKeyData[];
    alphaVariance?: VarianceData;
    startAlpha?: number;
    startAlphaVariance?: VarianceData;
    endAlpha?: number;
    endAlphaVariance?: VarianceData;
    scaleX?: CurveKeyData[];
    scaleY?: CurveKeyData[];
    scaleVariance?: VarianceData;
    startScaleX?: number;
    startScaleXVariance?: VarianceData;
    startScaleY?: number;
    startScaleYVariance?: VarianceData;
    endScaleX?: number;
    endScaleXVariance?: VarianceData;
    endScaleY?: number;
    endScaleYVariance?: VarianceData;
    tint?: ColorKeyData[];
    tintVariance?: ChannelVarianceData;
    startTint?: string;
    startTintVariance?: ChannelVarianceData;
    endTint?: string;
    endTintVariance?: ChannelVarianceData;
    width: number;
    widthVariance?: VarianceData;
    height: number;
    heightVariance?: VarianceData;
    speed?: CurveKeyData[];
    speedVariance?: VarianceData;
    startSpeed?: number;
    startSpeedVariance?: VarianceData;
    endSpeed?: number;
    endSpeedVariance?: VarianceData;
    endDirection?: { x: number; y: number };
    endDirectionVariance?: { x?: VarianceData; y?: VarianceData };
    rotation?: CurveKeyData[];
    rotationVariance?: VarianceData;
    spawnRotation?: { min: number; max: number };
    spawn?: { radius: number; innerRadius?: number; direction?: 'emit' | 'outward' | 'inward' | 'tangent' };
}

export interface ParticleEffectData {
    /** Free text for people editing the file; the game ignores it. */
    note?: string;
    texture: ParticleTextureName;
    /** `add` brightens what is under it (glows); `normal` paints over it (the default). */
    blendMode?: 'normal' | 'add';
    maxParticles?: number;
    emitPerSecond?: number;
    duration?: number;
    emitAngle?: number;
    spreadAmount?: number;
    emitRotationSpeed?: number;
    emitRotateClockwise?: boolean;
    burstCount?: number;
    maxPoolSize?: number;
    particleOptions: ParticleOptionsData;
}

/**
 * Every field a file may hold, in the order a file lists them (`orderEffect`), so a typo is an error instead of a
 * silently ignored line, and a curve written in place of a pair lands where the pair was.
 */
const EFFECT_KEYS = [
    'note', 'texture', 'blendMode', 'emitPerSecond', 'maxParticles', 'burstCount', 'duration', 'emitAngle', 'spreadAmount',
    'emitRotationSpeed', 'emitRotateClockwise', 'maxPoolSize', 'particleOptions',
];
const OPTION_KEYS = [
    'maxAge', 'maxAgeVariance', 'width', 'widthVariance', 'height', 'heightVariance',
    'alpha', 'alphaVariance', 'startAlpha', 'startAlphaVariance', 'endAlpha', 'endAlphaVariance',
    'scaleX', 'scaleY', 'scaleVariance', 'startScaleX', 'startScaleXVariance', 'startScaleY', 'startScaleYVariance',
    'endScaleX', 'endScaleXVariance', 'endScaleY', 'endScaleYVariance',
    'tint', 'tintVariance', 'startTint', 'startTintVariance', 'endTint', 'endTintVariance',
    'speed', 'speedVariance', 'startSpeed', 'startSpeedVariance', 'endSpeed', 'endSpeedVariance',
    'endDirection', 'endDirectionVariance', 'rotation', 'rotationVariance', 'spawnRotation', 'spawn',
];
const EFFECT_KEY_SET = new Set(EFFECT_KEYS);
const OPTION_KEY_SET = new Set(OPTION_KEYS);

/** The effect with its fields in the file order above (unknown fields last, as they were). */
export function orderEffect(data: ParticleEffectData): ParticleEffectData {
    const o = sortKeys(data.particleOptions as unknown as Record<string, unknown>, OPTION_KEYS);
    return sortKeys({ ...data, particleOptions: o } as unknown as Record<string, unknown>, EFFECT_KEYS) as unknown as ParticleEffectData;
}

function sortKeys(obj: Record<string, unknown>, order: string[]): Record<string, unknown> {
    const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
    return Object.fromEntries(Object.entries(obj).sort(([a], [b]) => rank(a) - rank(b)));
}

const HEX = /^#[0-9a-f]{6}$/i;

/**
 * Problems in one effect's data, as readable lines (empty when it is fine). Checks what a hand edit gets wrong:
 * unknown fields, missing required ones, bad colours, eases and curve keys.
 */
export function validateParticleEffect(data: unknown): string[] {
    const errors: string[] = [];
    if (!isObject(data)) return ['the file must hold one JSON object'];
    for (const k of Object.keys(data)) if (!EFFECT_KEY_SET.has(k)) errors.push(`unknown field "${k}"`);
    if (!PARTICLE_TEXTURES.includes(data.texture as ParticleTextureName)) {
        errors.push(`texture must be one of ${PARTICLE_TEXTURES.join(', ')} (got ${JSON.stringify(data.texture)})`);
    }
    if (data.blendMode !== undefined && data.blendMode !== 'normal' && data.blendMode !== 'add') errors.push('blendMode must be "normal" or "add"');
    for (const k of ['maxParticles', 'emitPerSecond', 'duration', 'emitAngle', 'spreadAmount', 'emitRotationSpeed', 'burstCount', 'maxPoolSize']) {
        if (data[k] !== undefined && !isNum(data[k])) errors.push(`${k} must be a number`);
    }
    if (isNum(data.emitPerSecond) && data.emitPerSecond <= 0) errors.push('emitPerSecond must be above 0');
    const o = data.particleOptions;
    if (!isObject(o)) {
        errors.push('particleOptions is missing');
        return errors;
    }
    for (const k of Object.keys(o)) if (!OPTION_KEY_SET.has(k)) errors.push(`unknown field "particleOptions.${k}"`);
    for (const k of ['maxAge', 'width', 'height']) if (!isNum(o[k])) errors.push(`particleOptions.${k} must be a number`);
    if (isNum(o.maxAge) && o.maxAge <= 0) errors.push('particleOptions.maxAge must be above 0');
    for (const k of ['startTint', 'endTint']) {
        if (o[k] !== undefined && !(typeof o[k] === 'string' && HEX.test(o[k] as string))) errors.push(`particleOptions.${k} must be "#rrggbb"`);
    }
    for (const prop of CURVE_PROPS) checkKeys(o[prop], `particleOptions.${prop}`, 'v', errors);
    checkKeys(o.tint, 'particleOptions.tint', 'color', errors);
    return errors;
}

function checkKeys(keys: unknown, where: string, value: 'v' | 'color', errors: string[]): void {
    if (keys === undefined) return;
    if (!Array.isArray(keys) || keys.length === 0) {
        errors.push(`${where} must be a list of keys`);
        return;
    }
    keys.forEach((k, i) => {
        if (!isObject(k) || !isNum(k.t)) return errors.push(`${where}[${i}] needs a number t (0 birth to 1 death)`);
        if (value === 'v' && !isNum(k.v)) errors.push(`${where}[${i}] needs a number v`);
        if (value === 'color' && !(typeof k.color === 'string' && HEX.test(k.color))) errors.push(`${where}[${i}].color must be "#rrggbb"`);
        if (k.ease !== undefined && !isEase(k.ease)) {
            errors.push(`${where}[${i}].ease must be one of ${Object.keys(Ease).join(', ')} or [x1, y1, x2, y2] with x1, x2 in 0..1`);
        }
    });
}

function isEase(e: unknown): boolean {
    if (typeof e === 'string') return e in Ease;
    return Array.isArray(e) && e.length === 4 && e.every(isNum) && e[0] >= 0 && e[0] <= 1 && e[2] >= 0 && e[2] <= 1;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An effect's name from its file path: `./particles/SentryTrail.json` is `SentryTrail`. */
export function effectNameFromPath(path: string): string {
    return path.replace(/^.*\//, '').replace(/\.json$/, '');
}

/**
 * JSON text laid out for hand editing: anything that fits on one line within `width` columns stays on one line
 * (a curve key, a variance, a short list), everything else breaks one entry per line. Deterministic, so the editor's
 * saves make small diffs.
 */
export function formatJson(value: unknown, width = 100): string {
    return fmt(value, 0, width, 0) + '\n';
}

function fmt(value: unknown, indent: number, width: number, prefix: number): string {
    const inline = inlineJson(value);
    if (inline.length + indent + prefix <= width || !(Array.isArray(value) || isObject(value))) return inline;
    const pad = ' '.repeat(indent + 2);
    if (Array.isArray(value)) {
        const items = value.map(v => pad + fmt(v, indent + 2, width, 0));
        return `[\n${items.join(',\n')}\n${' '.repeat(indent)}]`;
    }
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => {
            const key = JSON.stringify(k) + ': ';
            return pad + key + fmt(v, indent + 2, width, key.length);
        });
    return `{\n${entries.join(',\n')}\n${' '.repeat(indent)}}`;
}

function inlineJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(inlineJson).join(', ')}]`;
    if (isObject(value)) {
        const parts = Object.entries(value).filter(([, v]) => v !== undefined).map(([k, v]) => `${JSON.stringify(k)}: ${inlineJson(v)}`);
        return parts.length ? `{ ${parts.join(', ')} }` : '{}';
    }
    return JSON.stringify(value);
}
