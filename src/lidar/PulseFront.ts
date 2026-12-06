// Pure (no PIXI / Planck / DOM): when a LIDAR pulse's expanding front reaches something. `LidarManager` reports the
// live front once per frame while a pulse expands (`onPulseFront`); each listener keeps its own tracker.

/** The live front of the current pulse. Reused by `LidarManager` every frame: read it, never keep it. */
export interface PulseFront {
    /** Unique per pulse for the whole page (it never resets between levels). */
    readonly id: number;
    readonly originX: number;
    readonly originY: number;
    /** Meters from the origin the front has reached. */
    readonly radius: number;
}

export class PulseFrontTracker {
    private reachedId = -1;
    private seenId = -1;

    /**
     * True the first frame this pulse is reported (hearing: the pulse was just fired), once per pulse id.
     */
    isNew(front: Readonly<PulseFront>): boolean {
        if (front.id === this.seenId) return false;
        this.seenId = front.id;
        return true;
    }

    /**
     * True exactly once per pulse id: the first frame (x, y) lies within `radius + slack` of the origin.
     *
     * A disc test, not a thin band at the front, so something moving toward the origin between frames can't slip
     * through the front unseen; and because the pulse is spent on that first call, whatever the caller decides then
     * (hit, or occluded by a wall) stands for the rest of the pulse.
     */
    reached(front: Readonly<PulseFront>, x: number, y: number, slack: number): boolean {
        if (front.id === this.reachedId) return false;
        if (Math.hypot(x - front.originX, y - front.originY) > front.radius + slack) return false;
        this.reachedId = front.id;
        return true;
    }
}
