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

/** Rock test along a ray from (ox, oy) in unit direction (dx, dy): true when a wall lies within `maxT` meters. */
export type WallBlocks = (ox: number, oy: number, dx: number, dy: number, maxT: number) => boolean;

/** Lateral offsets (fractions of the radius) of the near-surface points a pulse is tested against: centre, then sides. */
const DISC_SAMPLES = [0, 0.7, -0.7] as const;

/**
 * Whether a pulse fired at (ox, oy) reaches a disc of `radius` centred at (cx, cy) through open air: true when the
 * origin is inside the disc, or a clear ray reaches the disc's near surface at its centre line or at either side
 * (±70% of the radius across). One ray to the centre missed a Stalker half-exposed round a corner (RISK-6). Pure.
 */
export function pulseReachesDisc(ox: number, oy: number, cx: number, cy: number, radius: number, blocks: WallBlocks): boolean {
    const dx = cx - ox, dy = cy - oy;
    const dist = Math.hypot(dx, dy);
    if (dist <= radius) return true;
    const ux = dx / dist, uy = dy / dist;
    for (const s of DISC_SAMPLES) {
        // The near-surface point at lateral offset s·radius (perpendicular (-uy, ux)), set back along the line of fire
        const back = radius * Math.sqrt(1 - s * s);
        const tx = cx - uy * s * radius - ux * back - ox;
        const ty = cy + ux * s * radius - uy * back - oy;
        const t = Math.hypot(tx, ty);
        if (t < 1e-9 || !blocks(ox, oy, tx / t, ty / t, t)) return true;
    }
    return false;
}
