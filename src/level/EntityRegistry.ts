/**
 * Every live entity of one level in a single insertion-ordered list plus a per-type index (pure: no
 * PIXI / Planck). `Level` owns one; positions come from an injected accessor so queries stay testable.
 *
 * Arrays returned by `all()` / `ofType()` are the live storage (no copies, no per-frame allocation):
 * iterate them with an index loop and never mutate them. Removal is a stable splice, so iteration order
 * (sprite creation order) is deterministic.
 *
 * @module EntityRegistry
 */
import { EntityType } from '../entities/types';
import type { Point } from '../utils/types';

export class EntityRegistry<E extends { readonly type: EntityType }> {
    private readonly entities: E[] = [];
    private readonly byType = new Map<EntityType, E[]>();

    /** @param positionOf the entity's center in meters, or null/undefined when it has none (skipped by `near`). */
    constructor(private readonly positionOf: (entity: E) => Readonly<Point> | null | undefined) {
        for (const type of Object.values(EntityType)) this.byType.set(type, []);
    }

    /** Appends the entity (no-op if it is already registered). */
    add(entity: E): void {
        if (this.has(entity)) return;
        this.entities.push(entity);
        this.bucket(entity.type).push(entity);
    }

    /** Removes the entity, keeping the order of the rest. False (and no change) if it was not registered. */
    remove(entity: E): boolean {
        const index = this.entities.indexOf(entity);
        if (index < 0) return false;
        this.entities.splice(index, 1);
        const bucket = this.bucket(entity.type);
        bucket.splice(bucket.indexOf(entity), 1);
        return true;
    }

    has(entity: E): boolean {
        return this.bucket(entity.type).includes(entity);
    }

    /** Every entity in insertion order (live array: do not mutate or keep while adding/removing). */
    all(): readonly E[] {
        return this.entities;
    }

    /** Entities of one type in insertion order (live array: do not mutate or keep while adding/removing). */
    ofType(type: EntityType): readonly E[] {
        return this.bucket(type);
    }

    count(type?: EntityType): number {
        return type === undefined ? this.entities.length : this.bucket(type).length;
    }

    /**
     * Entities whose position lies within `radius` (inclusive) of `center`, optionally of one type, in
     * insertion order. Allocation-free: clears and fills the caller-owned `out` and returns it.
     */
    near(center: Readonly<Point>, radius: number, out: E[], type?: EntityType): E[] {
        out.length = 0;
        const source = type === undefined ? this.entities : this.bucket(type);
        const r2 = radius * radius;
        for (let i = 0; i < source.length; i++) {
            const entity = source[i];
            const pos = this.positionOf(entity);
            if (!pos) continue;
            const dx = pos.x - center.x, dy = pos.y - center.y;
            if (dx * dx + dy * dy <= r2) out.push(entity);
        }
        return out;
    }

    /** Forgets every entity (does not destroy them). */
    clear(): void {
        this.entities.length = 0;
        for (const bucket of this.byType.values()) bucket.length = 0;
    }

    private bucket(type: EntityType): E[] {
        const bucket = this.byType.get(type);
        if (!bucket) throw new Error(`EntityRegistry: unknown entity type "${type}"`);
        return bucket;
    }
}
