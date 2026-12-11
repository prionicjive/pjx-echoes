import { LightOptions } from '../light/Light';
import { ParticleEffectType } from '../particles/types';
import { LightsConfig } from './LightsConfig';
import { SpritesheetConfig } from './SpritesheetConfig';

/**
 * Sentry looks (#187): texture, tint, size, light, particle effect and the collision shape that matches the
 * silhouette. `DEFAULT_SENTRY_LOOK` is the one normal play uses; `?debug&sentry=<name>` picks another for play-testing
 * (the `?debug` Sentry button cycles them, reloading the page). Gameplay (count, pickup, reveal) is the same for all.
 *
 * Collision fixtures are convex pieces in meters around the body centre: a circle, or a convex polygon of at most
 * 8 points (a concave outline is several polygons). Polygon points come from scripts/sentry-art.py, which draws the
 * texture from the same outline, so the body is the shape the player sees.
 */
export type SentryFixture =
    | { shape: 'circle'; radius: number }
    | { shape: 'polygon'; points: readonly (readonly [number, number])[] };

export interface SentryLook {
    /** One line for the `?debug` readout and the PR. */
    description: string;
    texture: string;
    /** Sprite size, meters (the frame's full width). */
    size: number;
    tint: number;
    light: LightOptions;
    particleEffect: ParticleEffectType;
    fixtures: readonly SentryFixture[];
    /** Largest spin at spawn, radians per second (random sign and amount); the body keeps any spin bounces add, up to 3x this. */
    spin: number;
}

/** Unit outline (1 = half the frame) -> meters for a sprite `size` meters wide. */
function scaled(points: readonly (readonly [number, number])[], size: number): (readonly [number, number])[] {
    return points.map(([x, y]) => [x * size / 2, y * size / 2] as const);
}

// scripts/sentry-art.py output: the shard's convex core and its 7 spikes (drawn at 0.9375 of the half-frame)
const SHARD_UNIT = 0.9375;
const SHARD_CORE: [number, number][] = [[-0.015, -0.407], [0.268, -0.269], [0.352, 0.125], [0.188, 0.331], [-0.191, 0.347], [-0.399, 0.048], [-0.328, -0.274]];
const SHARD_TIPS: [number, number][] = [[0.35, -0.81], [0.878, -0.293], [0.563, 0.631], [0.097, 0.955], [-0.815, 0.543], [-0.775, -0.295], [-0.427, -0.792]];
// The void's ragged rim, sampled at 8 angles just inside its fuzzy edge
const VOID_RIM: [number, number][] = [[-0.82, 0], [-0.565, -0.565], [0, -0.86], [0.559, -0.559], [0.846, 0], [0.584, 0.584], [0, 0.788], [-0.596, 0.596]];

const SHARD_SIZE = 0.8;
const shardPolys = [SHARD_CORE, ...SHARD_TIPS.map((tip, i) => [SHARD_CORE[i], tip, SHARD_CORE[(i + 1) % SHARD_CORE.length]])]
    .map(poly => ({ shape: 'polygon' as const, points: scaled(poly.map(([x, y]) => [x * SHARD_UNIT, y * SHARD_UNIT] as const), SHARD_SIZE) }));

export const SentryLooks = {
    shard: {
        description: 'Shard: a slowly turning seven-spike crystal, magenta glare, sparks thrown off its points',
        texture: SpritesheetConfig.Textures.sentryShard,
        size: SHARD_SIZE,
        tint: 0xe08cff,
        light: LightsConfig.SentryShardLight,
        particleEffect: 'SentryShardEmbers',
        fixtures: shardPolys,
        spin: 1.6,
    },
    void: {
        description: 'Void: a black maw with a burning violet rim, torn wisps spiralling into it',
        texture: SpritesheetConfig.Textures.sentryVoid,
        size: 0.65,
        tint: 0xb04dff,
        light: LightsConfig.SentryVoidLight,
        particleEffect: 'SentryVoidMaw',
        fixtures: [{ shape: 'polygon', points: scaled(VOID_RIM, 0.65) }],
        spin: 0.5,
    },
    nebula: {
        description: 'Nebula: the old disc as a hot core inside a swirling cloud it leaves behind',
        texture: SpritesheetConfig.Textures.sentry,
        size: 0.5,
        tint: 0xf3d6ff,
        light: LightsConfig.SentryLight,
        particleEffect: 'SentryNebula',
        fixtures: [{ shape: 'circle', radius: 0.25 }],
        spin: 0,
    },
} as const satisfies Record<string, SentryLook>;

export type SentryLookName = keyof typeof SentryLooks;

export const SENTRY_LOOK_NAMES = Object.keys(SentryLooks) as SentryLookName[];

export const DEFAULT_SENTRY_LOOK: SentryLookName = 'shard';

export function isSentryLookName(name: string | null): name is SentryLookName {
    return name !== null && Object.prototype.hasOwnProperty.call(SentryLooks, name);
}
