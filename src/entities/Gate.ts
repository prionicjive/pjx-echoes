import { LevelContext } from '../level/LevelContext';
import { Point } from '../utils/types';
import { BaseEntity, EntityContainers } from './BaseEntity';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { EntityType } from './types';

export interface GateOptions {
    spawnPoint: Point,
    containers: EntityContainers,
    levelContext: LevelContext,
    color: number,
    groupId: number
}

export class Gate extends BaseEntity {
    /** The switch/gate pair's color (tints the dissolve burst). */
    public readonly color: number;

    constructor(options: GateOptions) {
        const preset = EntitiesConfig.Gate;
        const center = Gate.centerOf(options.spawnPoint, preset);
        const sprite = Gate.buildSprite(preset, options.spawnPoint, options.color);
        const body = Gate.buildBody(preset, center, options.levelContext.getPhysicsWorld());

        super({
            services: options.levelContext.services,
            type: EntityType.Gate,
            sprite,
            body,
            containers: options.containers,
            groupId: options.groupId
        });

        this.color = options.color;
    }

}