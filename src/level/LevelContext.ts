import type * as planck from 'planck';
import type { AudioManager } from '../audio/AudioManager';
import type { SkinManager } from '../core/SkinManager';
import type { BaseEntity } from '../entities/BaseEntity';
import type { EntityType } from '../entities/types';
import type { LightManager } from '../light/LightManager';
import type { ParticleEffectManager } from '../particles/ParticleEffectManager';
import type { GridRayHit, LightCollisionData } from '../utils/SpatialGrid';
import type { Point } from '../utils/types';

/**
 * Global managers handed to level code, so it takes them from the context instead of reaching for `X.instance`.
 * Injected by World (today they are the singletons). Entities, `Level` and `CollisionDispatcher` read no
 * `X.instance` at all (ARCH-5, `architecture.test.ts`).
 */
export interface LevelServices {
    readonly lights: LightManager;
    readonly particles: ParticleEffectManager;
    readonly audio: AudioManager;
    /** The active skin, read by the Player when it is built. */
    readonly skins: SkinManager;
}

/** What entities and level systems may ask of the level they live in. */
export interface LevelContext {
    /** Walls + spatial grid for lights and LIDAR. */
    getLightCollision(): LightCollisionData;
    getPhysicsWorld(): planck.World;
    /**
     * First contour wall hit along `origin + t * direction` for `0 < t <= maxT` (`SpatialGrid.raycast`).
     * With a unit `direction`, `t` is in meters. `hit.index` indexes the contour edges. Pass `out` to
     * stay allocation-free in per-frame code. Null on no hit within `maxT` or a zero direction.
     */
    raycastWalls(origin: Readonly<Point>, direction: Readonly<Point>, maxT: number, out?: GridRayHit): GridRayHit | null;
    /**
     * The player's body center in meters. Live physics state: read it, never keep it across frames.
     * Valid once the player has spawned (it spawns last), so not from another entity's constructor.
     */
    getPlayerPosition(): Readonly<Point>;
    /**
     * Live entities whose body center lies within `radius` meters of `center`, optionally of one type.
     * Allocation-free: clears and fills the caller-owned `out` and returns it.
     */
    entitiesNear(center: Readonly<Point>, radius: number, out: BaseEntity[], type?: EntityType): BaseEntity[];
    /**
     * True while the game is actually being played (`GameFlow.acceptsGameplayEvents()`). Physics also steps behind
     * the exit card and while a new cave fades in; enemy AI holds still then.
     */
    isGameplayActive(): boolean;
    readonly services: LevelServices;
}
