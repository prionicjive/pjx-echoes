// Entity look files (#191, the entity part of #186): one hand-editable JSON file per entity type in
// `src/config/entities/`, read here into typed looks. Pure: no PIXI, no Planck, so the loader, the entity editor and
// the tests share it. Colours are "#rrggbb" strings, sizes are meters, angles are degrees.
//
// The JSON holds the look (sprite, tint, light, particle effect) and the shape of the body. What decides gameplay
// stays in code (`EntitiesConfig`): the body type, sensors and the collision category / mask bits.

/** Most vertices in one polygon fixture (Box2D's classic limit; Planck allows 12). */
export const MAX_POLYGON_POINTS = 8;

/** A point in meters, relative to the entity's center (+y is down, like the screen). */
export type Vec = [x: number, y: number];

export type ShapeSpec =
    | { shape: 'circle'; radius: number; x?: number; y?: number }
    | { shape: 'box'; width: number; height: number; x?: number; y?: number; angle?: number }
    /** Convex, 3 to `MAX_POLYGON_POINTS` points, in either winding. A concave outline is several polygons. */
    | { shape: 'polygon'; points: Vec[] };

/** Light options as they sit in a look file (colours as hex strings). Same fields as `LightOptions`. */
interface LightSpec {
    baseRadius: number;
    radiusVariance: number;
    baseAlpha: number;
    alphaVariance: number;
    numRays: number;
    startColor: string;
    endColor: string;
    flickerAlphaDuration: number;
    flickerAlphaDurationVariance: number;
    oscillateColorDuration: number;
    oscillateColorDurationVariance: number;
    oscillateColorDelay: number;
    oscillateColorDelayVariance: number;
}

interface BodySpec {
    density?: number;
    friction?: number;
    restitution?: number;
    linearDamping?: number;
    /** Keeps the body from turning (a non-circle shape otherwise spins when it hits walls). */
    fixedRotation?: boolean;
    /** Collision shapes. Left out (or empty), the body is the sprite's own circle or box (`defaultShapes`). */
    shapes?: ShapeSpec[];
}

/** One entity type's look file, as written in `src/config/entities/<type>.json`. */
export interface EntityLookFile {
    sprite: {
        /** Spritesheet frame name, e.g. "sentry.png". */
        texture: string;
        width: number;
        height: number;
        tint: string;
    };
    /** null: no light. */
    light: LightSpec | null;
    /** A particle effect preset name (`ParticleEffectsConfig` / `src/config/particles/`), or null for none. */
    particleEffect: string | null;
    body?: BodySpec;
}

/** Light options with numeric colours: exactly `LightOptions` (kept structural so this file stays pure). */
type LookLight = Omit<LightSpec, 'startColor' | 'endColor'> & { startColor: number; endColor: number };

/** A validated look, colours as 0xRRGGBB numbers, ready for `EntitiesConfig`. */
export interface EntityLook {
    sprite: { texture: string; width: number; height: number; color: number };
    light?: LookLight;
    particleEffect?: string;
    body: Required<Omit<BodySpec, 'shapes'>> & { shapes: ShapeSpec[] };
}

export class EntityLookError extends Error {}

const HEX = /^#[0-9a-fA-F]{6}$/;

function parseHexColor(value: unknown, where: string): number {
    if (typeof value !== 'string' || !HEX.test(value)) throw new EntityLookError(`${where}: expected a "#rrggbb" colour, got ${JSON.stringify(value)}`);
    return parseInt(value.slice(1), 16);
}

export function toHexColor(value: number): string {
    return `#${(value & 0xffffff).toString(16).padStart(6, '0')}`;
}

function num(value: unknown, where: string, opts: { min?: number; positive?: boolean; integer?: boolean } = {}): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new EntityLookError(`${where}: expected a number, got ${JSON.stringify(value)}`);
    if (opts.positive && value <= 0) throw new EntityLookError(`${where}: must be above 0, got ${value}`);
    if (opts.min !== undefined && value < opts.min) throw new EntityLookError(`${where}: must be at least ${opts.min}, got ${value}`);
    if (opts.integer && !Number.isInteger(value)) throw new EntityLookError(`${where}: must be a whole number, got ${value}`);
    return value;
}

const optNum = (value: unknown, where: string, fallback: number, opts?: { min?: number }): number =>
    value === undefined ? fallback : num(value, where, opts);

function obj(value: unknown, where: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new EntityLookError(`${where}: expected an object`);
    return value as Record<string, unknown>;
}

/** Twice the signed area of a polygon (positive = counter-clockwise in y-up maths). */
function signedArea2(points: readonly Vec[]): number {
    let a = 0;
    for (let i = 0; i < points.length; i++) {
        const [x0, y0] = points[i];
        const [x1, y1] = points[(i + 1) % points.length];
        a += x0 * y1 - x1 * y0;
    }
    return a;
}

/** True when every turn of the outline goes the same way (no dents) and it encloses some area. */
export function isConvex(points: readonly Vec[]): boolean {
    if (points.length < 3) return false;
    let sign = 0;
    for (let i = 0; i < points.length; i++) {
        const [ax, ay] = points[i];
        const [bx, by] = points[(i + 1) % points.length];
        const [cx, cy] = points[(i + 2) % points.length];
        const cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx);
        if (Math.abs(cross) < 1e-9) continue;
        const s = Math.sign(cross);
        if (sign === 0) sign = s;
        else if (s !== sign) return false;
    }
    return sign !== 0 && Math.abs(signedArea2(points)) > 1e-6;
}

function parseShape(value: unknown, where: string): ShapeSpec {
    const s = obj(value, where);
    const at = (k: string) => (s[k] === undefined ? {} : { [k]: num(s[k], `${where}.${k}`) });
    switch (s.shape) {
        case 'circle':
            return { shape: 'circle', radius: num(s.radius, `${where}.radius`, { positive: true }), ...at('x'), ...at('y') };
        case 'box':
            return {
                shape: 'box',
                width: num(s.width, `${where}.width`, { positive: true }),
                height: num(s.height, `${where}.height`, { positive: true }),
                ...at('x'), ...at('y'), ...at('angle'),
            };
        case 'polygon': {
            if (!Array.isArray(s.points)) throw new EntityLookError(`${where}.points: expected a list of [x, y] points`);
            const points = s.points.map((p, i): Vec => {
                if (!Array.isArray(p) || p.length !== 2) throw new EntityLookError(`${where}.points[${i}]: expected [x, y]`);
                return [num(p[0], `${where}.points[${i}][0]`), num(p[1], `${where}.points[${i}][1]`)];
            });
            if (points.length < 3 || points.length > MAX_POLYGON_POINTS) {
                throw new EntityLookError(`${where}.points: a polygon needs 3 to ${MAX_POLYGON_POINTS} points, got ${points.length} (split a bigger outline into several polygons)`);
            }
            if (!isConvex(points)) throw new EntityLookError(`${where}.points: the polygon must be convex (split a dented outline into several convex polygons)`);
            return { shape: 'polygon', points };
        }
        default:
            throw new EntityLookError(`${where}.shape: expected "circle", "box" or "polygon", got ${JSON.stringify(s.shape)}`);
    }
}

function parseLight(value: unknown, where: string): LookLight {
    const l = obj(value, where);
    const n = (k: keyof LightSpec, o?: Parameters<typeof num>[2]) => num(l[k], `${where}.${k}`, o);
    const light: LookLight = {
        baseRadius: n('baseRadius', { positive: true }),
        radiusVariance: n('radiusVariance', { min: 0 }),
        baseAlpha: n('baseAlpha', { min: 0 }),
        alphaVariance: n('alphaVariance', { min: 0 }),
        numRays: n('numRays', { positive: true, integer: true }),
        startColor: parseHexColor(l.startColor, `${where}.startColor`),
        endColor: parseHexColor(l.endColor, `${where}.endColor`),
        flickerAlphaDuration: n('flickerAlphaDuration', { min: 0 }),
        flickerAlphaDurationVariance: n('flickerAlphaDurationVariance', { min: 0 }),
        oscillateColorDuration: n('oscillateColorDuration', { min: 0 }),
        oscillateColorDurationVariance: n('oscillateColorDurationVariance', { min: 0 }),
        oscillateColorDelay: n('oscillateColorDelay', { min: 0 }),
        oscillateColorDelayVariance: n('oscillateColorDelayVariance', { min: 0 }),
    };
    if (light.baseRadius <= light.radiusVariance) throw new EntityLookError(`${where}: baseRadius must be above radiusVariance (the smallest radius stays positive)`);
    if (light.baseAlpha - light.alphaVariance < 0 || light.baseAlpha + light.alphaVariance > 1) {
        throw new EntityLookError(`${where}: baseAlpha ± alphaVariance must stay within 0 to 1`);
    }
    return light;
}

/** The body you get with no `shapes`: a circle for round entities, else a box, both the sprite's size. */
function defaultShapes(sprite: { width: number; height: number }, round: boolean): ShapeSpec[] {
    return round
        ? [{ shape: 'circle', radius: Math.min(sprite.width, sprite.height) / 2 }]
        : [{ shape: 'box', width: sprite.width, height: sprite.height }];
}

/**
 * Validates one look file. `name` labels errors (the file name); `round` picks the default shape. Throws
 * `EntityLookError` naming the bad field, so a typo in a hand edit fails loudly at load and in the tests.
 */
export function parseEntityLook(raw: unknown, name: string, round: boolean): EntityLook {
    const file = obj(raw, name);
    const s = obj(file.sprite, `${name}.sprite`);
    if (typeof s.texture !== 'string' || !s.texture) throw new EntityLookError(`${name}.sprite.texture: expected a spritesheet frame name`);
    const sprite = {
        texture: s.texture,
        width: num(s.width, `${name}.sprite.width`, { positive: true }),
        height: num(s.height, `${name}.sprite.height`, { positive: true }),
        color: parseHexColor(s.tint, `${name}.sprite.tint`),
    };
    if (!('light' in file)) throw new EntityLookError(`${name}.light: missing (use null for no light)`);
    if (!('particleEffect' in file)) throw new EntityLookError(`${name}.particleEffect: missing (use null for none)`);
    if (file.particleEffect !== null && (typeof file.particleEffect !== 'string' || !file.particleEffect)) {
        throw new EntityLookError(`${name}.particleEffect: expected a preset name or null`);
    }
    const b = file.body === undefined ? {} : obj(file.body, `${name}.body`);
    if (b.fixedRotation !== undefined && typeof b.fixedRotation !== 'boolean') throw new EntityLookError(`${name}.body.fixedRotation: expected true or false`);
    if (b.shapes !== undefined && !Array.isArray(b.shapes)) throw new EntityLookError(`${name}.body.shapes: expected a list`);
    const shapes = ((b.shapes as unknown[] | undefined) ?? []).map((v, i) => parseShape(v, `${name}.body.shapes[${i}]`));
    return {
        sprite,
        light: file.light === null ? undefined : parseLight(file.light, `${name}.light`),
        particleEffect: (file.particleEffect as string | null) ?? undefined,
        body: {
            density: optNum(b.density, `${name}.body.density`, 1, { min: 0 }),
            friction: optNum(b.friction, `${name}.body.friction`, 0, { min: 0 }),
            restitution: optNum(b.restitution, `${name}.body.restitution`, 0, { min: 0 }),
            linearDamping: optNum(b.linearDamping, `${name}.body.linearDamping`, 0, { min: 0 }),
            fixedRotation: (b.fixedRotation as boolean | undefined) ?? false,
            shapes: shapes.length ? shapes : defaultShapes(sprite, round),
        },
    };
}

/** Back to the file form (for the editor's Save / Copy): hex colours, fixed key order, nothing implicit dropped. */
export function toLookFile(look: EntityLook): EntityLookFile {
    const { startColor, endColor, ...lightRest } = look.light ?? ({} as LookLight);
    return {
        sprite: { texture: look.sprite.texture, width: look.sprite.width, height: look.sprite.height, tint: toHexColor(look.sprite.color) },
        light: look.light
            ? {
                baseRadius: lightRest.baseRadius, radiusVariance: lightRest.radiusVariance,
                baseAlpha: lightRest.baseAlpha, alphaVariance: lightRest.alphaVariance, numRays: lightRest.numRays,
                startColor: toHexColor(startColor), endColor: toHexColor(endColor),
                flickerAlphaDuration: lightRest.flickerAlphaDuration, flickerAlphaDurationVariance: lightRest.flickerAlphaDurationVariance,
                oscillateColorDuration: lightRest.oscillateColorDuration, oscillateColorDurationVariance: lightRest.oscillateColorDurationVariance,
                oscillateColorDelay: lightRest.oscillateColorDelay, oscillateColorDelayVariance: lightRest.oscillateColorDelayVariance,
            }
            : null,
        particleEffect: look.particleEffect ?? null,
        body: { ...look.body, shapes: look.body.shapes.map(s => ({ ...s })) },
    };
}

/**
 * JSON text for a look file: two-space indent, but each `[x, y]` point on one line so polygons stay readable and
 * diffs stay small. Ends with a newline.
 */
export function formatLookJson(file: EntityLookFile): string {
    return JSON.stringify(file, null, 2).replace(/\[\s+(-?[\d.e+-]+),\s+(-?[\d.e+-]+)\s+\]/g, '[$1, $2]') + '\n';
}
