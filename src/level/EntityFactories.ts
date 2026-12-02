/**
 * Factory table: one constructor per `EntityType`, turning a `SpawnDescriptor` into a live entity
 * (PIXI sprite, Planck body, light, particle effect). The mapped type makes `tsc` reject a missing type;
 * `src/testing/entityFactories.test.ts` pins the keys too.
 *
 * @module EntityFactories
 */
import { Config } from '../config/Config';
import { Anti } from '../entities/Anti';
import type { BaseEntity } from '../entities/BaseEntity';
import { Exit } from '../entities/Exit';
import { Gate } from '../entities/Gate';
import { Player } from '../entities/Player';
import { Sentry } from '../entities/Sentry';
import { Switch } from '../entities/Switch';
import { Torch } from '../entities/Torch';
import type { EntityType } from '../entities/types';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import type { Point } from '../utils/types';
import type { SpawnDescriptor } from './EntitySpawn';
import type { LevelContainers } from './Level';
import type { LevelContext } from './LevelContext';

/** What every factory gets besides its descriptor. */
export interface SpawnEnv {
    ctx: LevelContext;
    containers: LevelContainers;
    /** Player LIDAR trigger (body position in meters). */
    fireLidar(origin: Point): void;
}

type EntityFactory<K extends EntityType> = (spawn: SpawnDescriptor<K>, env: SpawnEnv) => BaseEntity;

const ENTITY_FACTORIES: { [K in EntityType]: EntityFactory<K> } = {
    Player: (spawn, { ctx, containers, fireLidar }) => new Player({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.preEntitiesContainer,
        },
        levelContext: ctx,
        onFireLidar: fireLidar,
    }),
    Sentry: (spawn, { ctx, containers }) => new Sentry({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.postEntitiesContainer,
        },
        initialVelocity: PhysicsUtils.randomUnitVector().mul(Config.Sentry.maxSpeed),
        levelContext: ctx,
    }),
    Torch: (spawn, { ctx, containers }) => new Torch({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.preEntitiesContainer,
        },
        levelContext: ctx,
    }),
    Anti: (spawn, { ctx, containers }) => new Anti({
        spawnPoint: spawn.position,
        containers: { containerForEntity: containers.entitiesContainer },
        levelContext: ctx,
    }),
    Exit: (spawn, { ctx, containers }) => new Exit({
        spawnPoint: spawn.position,
        containers: { containerForEntity: containers.entitiesContainer },
        levelContext: ctx,
        groupId: spawn.props.groupId,
    }),
    Gate: (spawn, { ctx, containers }) => new Gate({
        spawnPoint: spawn.position,
        containers: { containerForEntity: containers.entitiesContainer },
        levelContext: ctx,
        color: spawn.props.color,
        groupId: spawn.props.groupId,
    }),
    Switch: (spawn, { ctx, containers }) => new Switch({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.preEntitiesContainer,
        },
        levelContext: ctx,
        color: spawn.props.color,
        groupId: spawn.props.groupId,
    }),
};

/** Builds the live entity for one descriptor via the factory table. */
export function spawnEntity(spawn: SpawnDescriptor, env: SpawnEnv): BaseEntity {
    // The table is keyed by type, so the descriptor always matches its factory; TS can't correlate the union.
    const factory = ENTITY_FACTORIES[spawn.type] as EntityFactory<EntityType>;
    return factory(spawn, env);
}
