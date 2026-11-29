import { Segment } from '../utils/types';
import type { LightCollisionData } from '../utils/SpatialGrid';
import * as planck from 'planck';

export interface LevelContext {
    getEdgesList(): Segment[];
    /** Walls + spatial grid for lights and LIDAR. */
    getLightCollision(): LightCollisionData;
    getPhysicsWorld(): planck.World;
}