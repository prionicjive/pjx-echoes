import type { LightCollisionData } from '../utils/SpatialGrid';
import * as planck from 'planck';

export interface LevelContext {
    /** Walls + spatial grid for lights and LIDAR. */
    getLightCollision(): LightCollisionData;
    getPhysicsWorld(): planck.World;
}
