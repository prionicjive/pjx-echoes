import { EntityType } from "../entities/types";
import { LightOptions } from "../light/Light";
import { CreateBodyOptions } from "../utils/PhysicsUtils";
import { Config } from "./Config";
import { ParticleEffectOptions } from "../particles/ParticleEffect";
import { ParticleEffectsConfig } from "./ParticleEffectsConfig";
import { ParticleEffectType } from "../particles/types";
import { EntityLooks, parseLookFor } from "./EntityLooks";
import type { EntityLook } from "./EntityLook";

interface EntitySprite {
    texture: string;
    widthInMeters: number;
    heightInMeters: number;
    color: number;
}

export interface EntityPreset {
    sprite: EntitySprite;
    body?: CreateBodyOptions;
    light?: LightOptions;
    particleEffect?: ParticleEffectOptions;
}

/** What only code decides about an entity's body: its Planck type and collision filter (contact routing). */
interface BodyRules {
    type: 'static' | 'dynamic';
    isSensor?: boolean;
    filterCategoryBits: number;
    filterMaskBits: number;
}

/** Resolves a look file's particle effect name, failing loudly on a typo. */
function particleEffectOf(name: string | undefined, type: EntityType): ParticleEffectOptions | undefined {
    if (name === undefined) return undefined;
    const effect = (ParticleEffectsConfig as Record<string, ParticleEffectOptions>)[name];
    if (!effect) {
        throw new Error(`${type.toLowerCase()}.json: unknown particleEffect "${name}" (one of ${Object.keys(ParticleEffectsConfig).join(', ')})`);
    }
    return effect;
}

/**
 * One entity type's preset: the look (sprite, tint, light, particle effect, body shapes and material) from its file in
 * `src/config/entities/` (#191), plus the body rules that stay in code.
 */
export function presetFrom(type: EntityType, look: EntityLook, rules: BodyRules): EntityPreset {
    const { isSensor, filterCategoryBits, filterMaskBits } = rules;
    return {
        sprite: {
            texture: look.sprite.texture,
            widthInMeters: look.sprite.width,
            heightInMeters: look.sprite.height,
            color: look.sprite.color,
        },
        body: {
            type: rules.type,
            linearDamping: look.body.linearDamping,
            fixedRotation: look.body.fixedRotation,
            shapes: look.body.shapes,
            fixture: {
                friction: look.body.friction,
                density: look.body.density,
                restitution: look.body.restitution,
                isSensor: isSensor ?? false,
                filterCategoryBits,
                filterMaskBits,
            },
        },
        light: look.light ? { ...look.light } : undefined,
        particleEffect: particleEffectOf(look.particleEffect as ParticleEffectType | undefined, type),
    };
}

const C = Config.Physics.Collision;

/**
 * Body rules per entity type. The look and body shape live in the JSON files; the collision filter stays here (every
 * pair these masks let touch needs a `CONTACT_RULES` row; `collisionMasks.ts` reads these literals).
 */
export const ENTITY_BODY_RULES: Record<EntityType, BodyRules> = {
    Stalker: {
        type: 'dynamic',
        filterCategoryBits: C.categoryStalker,
        filterMaskBits: C.categoryEdge | C.categoryPlayer | C.categoryGate | C.categoryStalker,
    },
    Sentry: {
        type: 'dynamic',
        filterCategoryBits: C.categorySentry,
        filterMaskBits: C.categoryEdge | C.categoryPlayer | C.categorySentry | C.categoryGate,
    },
    Player: {
        type: 'dynamic',
        filterCategoryBits: C.categoryPlayer,
        filterMaskBits: C.categoryEdge | C.categorySentry | C.categoryExit | C.categoryTorch | C.categoryGate
            | C.categorySwitch | C.categoryStalker,
    },
    Torch: {
        type: 'static',
        isSensor: true,
        filterCategoryBits: C.categoryTorch,
        filterMaskBits: C.categoryPlayer,
    },
    Exit: {
        type: 'static',
        isSensor: true,
        filterCategoryBits: C.categoryExit,
        filterMaskBits: C.categoryPlayer,
    },
    Gate: {
        type: 'static',
        filterCategoryBits: C.categoryGate,
        filterMaskBits: C.categoryPlayer | C.categorySentry | C.categoryStalker,
    },
    Switch: {
        type: 'static',
        isSensor: true,
        filterCategoryBits: C.categorySwitch,
        filterMaskBits: C.categoryPlayer,
    },
};

export const EntitiesConfig = Object.fromEntries(
    (Object.keys(ENTITY_BODY_RULES) as EntityType[]).map(type => [type, presetFrom(type, EntityLooks[type], ENTITY_BODY_RULES[type])]),
) as Record<EntityType, EntityPreset>;

/**
 * The preset for another look file of `type` (an extra candidate such as `sentry.void.json`, #187): parsed and checked
 * like the main file, with the same body rules.
 */
export function presetForLookFile(type: EntityType, raw: unknown, fileName: string): EntityPreset {
    return presetFrom(type, parseLookFor(type, raw, fileName), ENTITY_BODY_RULES[type]);
}
