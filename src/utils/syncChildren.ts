/**
 * Child-list sync for the lightmap containers (`LightRenderPipeline`). Pure: no PIXI import (`PIXI.Container`
 * satisfies `ChildList`), so it is unit-tested.
 */

/** What `syncChildren` needs from a container. */
export interface ChildList<T> {
    readonly children: readonly T[];
    removeChildren(): unknown;
    addChild(...children: T[]): unknown;
}

/**
 * Makes `container` hold exactly `desired`, in order. Touches the children only when they differ (adding or
 * removing a child makes PIXI rebuild the container's whole draw list), so a steady frame does no child work.
 * Returns true when it rebuilt the list.
 */
export function syncChildren<T>(container: ChildList<T>, desired: readonly T[]): boolean {
    const children = container.children;
    if (children.length === desired.length) {
        let same = true;
        for (let i = 0; i < desired.length; i++) {
            if (children[i] !== desired[i]) {
                same = false;
                break;
            }
        }
        if (same) return false;
    }
    container.removeChildren();
    if (desired.length > 0) container.addChild(...desired);
    return true;
}
