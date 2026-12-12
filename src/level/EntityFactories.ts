/**
 * Factory table: one constructor per `EntityType`, turning a `SpawnDescriptor` into a live entity
 * (PIXI sprite, Planck body, light, particle effect). The mapped type makes `tsc` reject a missing type;
 * `src/testing/entityFactories.test.ts` pins the keys too.
 *
 * @module EntityFactories
 */
import type { LidarPulseStyle } from '../config/LidarConfig';
import type { NavPath } from '../ai/NavGrid';
import type { StalkerStrategyName } from '../ai/StalkerBrain';
import { Config } from '../config/Config';
import type { SentryLookName } from '../config/SentryLookNames';
import type { StalkerLookName } from '../config/StalkerLookNames';
import type { BaseEntity } from '../entities/BaseEntity';
import { Exit } from '../entities/Exit';
import { Gate } from '../entities/Gate';
import { Player } from '../entities/Player';
import { Sentry } from '../entities/Sentry';
import { Stalker } from '../entities/Stalker';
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
    /** Player LIDAR trigger (body position in meters); `style` only changes its look (the Ascendant sonar, #207). */
    fireLidar(origin: Point, style?: LidarPulseStyle): void;
    /** How fast the player's light (their health) fades while playing, meters per second. */
    lightFadePerSecond: number;
    stalker: StalkerEnv;
    /** Which Sentry look to build (#187; `?debug&sentry=`). */
    sentryLook: SentryLookName;
    /** Which Stalker look to build (`?debug&stalker=`). */
    stalkerLook: StalkerLookName;
}

/** Stalker AI wiring from the level. */
interface StalkerEnv {
    /** The level's nav grid (closed gates blocked). */
    nav: NavPath;
    /** The pursuit strategy to run now (read every step). */
    strategy(): StalkerStrategyName;
    /** The pursuit speed scale to run now (read every step; the `?debug` Stalker speed A/B). */
    speedScale(): number;
    /** A seeded random source for the Stalker spawned on `tile`. */
    randomFor(tile: Readonly<Point>): () => number;
}

type EntityFactory<K extends EntityType> = (spawn: SpawnDescriptor<K>, env: SpawnEnv) => BaseEntity;

const ENTITY_FACTORIES: { [K in EntityType]: EntityFactory<K> } = {
    Player: (spawn, { ctx, containers, fireLidar, lightFadePerSecond }) => new Player({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.playerTrailContainer,
        },
        levelContext: ctx,
        onFireLidar: fireLidar,
        lightFadePerSecond,
    }),
    Sentry: (spawn, { ctx, containers, sentryLook }) => new Sentry({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.postEntitiesContainer,
        },
        initialVelocity: PhysicsUtils.randomUnitVector().mul(Config.Sentry.maxSpeed),
        levelContext: ctx,
        look: sentryLook,
    }),
    Torch: (spawn, { ctx, containers }) => new Torch({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            containerForParticleEffects: containers.preEntitiesContainer,
        },
        levelContext: ctx,
    }),
    Stalker: (spawn, { ctx, containers, stalker, stalkerLook }) => new Stalker({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            // under the body, inside the masked group: a look's particles never give it away in the dark
            containerForParticleEffects: containers.preEntitiesContainer,
        },
        levelContext: ctx,
        nav: stalker.nav,
        strategy: stalker.strategy,
        speedScale: stalker.speedScale,
        random: stalker.randomFor(spawn.position),
        look: stalkerLook,
    }),
    Exit: (spawn, { ctx, containers }) => new Exit({
        spawnPoint: spawn.position,
        containers: {
            containerForEntity: containers.entitiesContainer,
            // The exit's idle motes (#200), under the entity like the torch's rings
            containerForParticleEffects: containers.preEntitiesContainer,
        },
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
