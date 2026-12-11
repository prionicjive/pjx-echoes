// PIXI/Planck side of level building: a pure LevelBlueprint (what the cave is) + the live dependencies
// -> a Level (physics body, lights, wall renderer, entities). Generation itself lives in LevelBlueprint.
import { BuildPhase, DebugOverlay } from '../dev/DebugOverlay';
import { Level, type LevelOptions } from './Level';
import type { BlueprintPhase, LevelBlueprint } from './LevelBlueprint';

/** What a Level needs besides its blueprint. */
export type LevelDeps = Pick<LevelOptions,
    'physicsWorld' | 'physicsManager' | 'containers' | 'lidarManager' | 'services' | 'debug' | 'isGameplayActive'
    | 'lightFadePerSecond' | 'onStalkersCleared' | 'showDust'>;

export class LevelFactory {
    static create(blueprint: LevelBlueprint, deps: LevelDeps): Level {
        return new Level({
            ...deps,
            contours: blueprint.contours,
            map: blueprint.map,
            entitiesOptions: blueprint.skeleton,
            seed: blueprint.seed,
        });
    }

    /** `onPhase` hook for the blueprint builders: feeds the `?debug` level-build buckets (placement counts as map). */
    static readonly markPhase = (phase: BlueprintPhase): void => {
        DebugOverlay.current?.markBuild(phase === 'contours' ? BuildPhase.Contours : BuildPhase.Map);
    };
}
