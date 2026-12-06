/**
 * Spawn descriptors: the device-free `{ type, position, props }` list a `Level` turns into live entities
 * through its factory table (`EntityFactories`). Pure (no PIXI / Planck).
 *
 * @module EntitySpawn
 */
import { EntityType } from '../entities/types';
import type { Point } from '../utils/types';
import type { LevelSkeleton } from './LevelSkeleton';

type NoProps = Record<string, never>;

/** Per-type extra spawn data. Every `EntityType` must have an entry (enforced by `SpawnDescriptor`). */
interface SpawnProps {
    Player: NoProps;
    Sentry: NoProps;
    Torch: NoProps;
    Anti: NoProps;
    Stalker: NoProps;
    Exit: { groupId: number };
    Gate: { groupId: number; color: number };
    Switch: { groupId: number; color: number };
}

/** One entity to spawn: its type, top-left tile position in meters, and type-specific props. */
export type SpawnDescriptor<K extends EntityType = EntityType> =
    K extends EntityType ? { type: K; position: Point; props: SpawnProps[K] } : never;

/**
 * Flattens a skeleton into spawn descriptors in creation order, which is also sprite z-order in the
 * entity container and light registration order: per exit group the exit, its gates, then its switch
 * (if gated); then torches, antis, Sentries, Stalkers; the player last (drawn on top).
 * Positions are copied, so entities never share points with the skeleton.
 */
export function spawnListFromSkeleton(skeleton: LevelSkeleton): SpawnDescriptor[] {
    const list: SpawnDescriptor[] = [];
    const at = (p: Point): Point => ({ x: p.x, y: p.y });

    for (const group of skeleton.exitGroups) {
        const { id: groupId, color } = group;
        list.push({ type: EntityType.Exit, position: at(group.exitPosition), props: { groupId } });
        for (const gate of group.gatesPositions) {
            list.push({ type: EntityType.Gate, position: at(gate), props: { groupId, color } });
        }
        if (group.switchPosition) {
            list.push({ type: EntityType.Switch, position: at(group.switchPosition), props: { groupId, color } });
        }
    }
    for (const p of skeleton.torchPositions) list.push({ type: EntityType.Torch, position: at(p), props: {} });
    for (const p of skeleton.antiPositions) list.push({ type: EntityType.Anti, position: at(p), props: {} });
    for (const p of skeleton.sentryPositions) list.push({ type: EntityType.Sentry, position: at(p), props: {} });
    for (const p of skeleton.stalkerPositions) list.push({ type: EntityType.Stalker, position: at(p), props: {} });
    list.push({ type: EntityType.Player, position: at(skeleton.playerSpawnPosition), props: {} });

    return list;
}
