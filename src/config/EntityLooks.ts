// The entity look files (#191), loaded and validated. Pure (JSON only): `Config`, `StalkerConfig` and the tests read
// it without PIXI. Hand-edit the JSON files, or use the entity editor (`/entities.html`, docs/entity-editor.md).
import { EntityType } from '../entities/types';
import { parseEntityLook, type EntityLook } from './EntityLook';
import player from './entities/player.json';
import sentry from './entities/sentry.json';
import stalker from './entities/stalker.json';
import torch from './entities/torch.json';
import exit from './entities/exit.json';
import gate from './entities/gate.json';
import switchLook from './entities/switch.json';

/** The raw file of each entity type (the editor starts from these). */
export const ENTITY_LOOK_FILES: Record<EntityType, unknown> = {
    Player: player,
    Sentry: sentry,
    Stalker: stalker,
    Torch: torch,
    Exit: exit,
    Gate: gate,
    Switch: switchLook,
};

/** File name of each look under `src/config/entities/`. */
export const lookFileName = (type: EntityType): string => `${type.toLowerCase()}.json`;

/** Round entities get a circle body when their file lists no shapes; the rest get a box. */
const ROUND_ENTITIES: ReadonlySet<EntityType> = new Set([EntityType.Player, EntityType.Sentry, EntityType.Stalker]);

/** `fileName` names another file of the type in errors (a candidate look, #187); its main file by default. */
export const parseLookFor = (type: EntityType, raw: unknown, fileName = lookFileName(type)): EntityLook =>
    parseEntityLook(raw, fileName, ROUND_ENTITIES.has(type));

export const EntityLooks = Object.fromEntries(
    (Object.keys(ENTITY_LOOK_FILES) as EntityType[]).map(type => [type, parseLookFor(type, ENTITY_LOOK_FILES[type])]),
) as Record<EntityType, EntityLook>;

if (!EntityLooks.Player.light) throw new Error('player.json: the player needs a light (it is their health)');
