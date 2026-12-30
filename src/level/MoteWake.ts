// Pure (no PIXI / Planck / DOM): the air the moving orb stirs, as a velocity at any point. Meters and seconds.
import { MotesConfig } from '../config/MotesConfig';

/** A swirl the orb left behind. `spin`: signed top speed when new, m/s. */
interface Swirl { x: number; y: number; spin: number; age: number }

const { wake: WAKE } = MotesConfig;
/** Farther than this many core sizes the flow is too slow to see. */
const REACH = 2.6;

/**
 * Two parts, both free of sources and sinks, so stirring never gathers motes into clumps: the air the orb pushes ahead,
 * which flows back around its sides, and swirls it sheds to alternate sides, which fade where they are.
 */
export class MoteWake {
    private swirls: Swirl[] = [];
    private x = NaN;
    private y = NaN;
    private vx = 0;
    private vy = 0;
    private sinceSwirl = 0;
    private side = 1;
    /** Everything outside is still. Empty (min above max) while nothing moves. */
    readonly bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };

    /** One frame with the orb at (x, y). */
    update(dt: number, x: number, y: number): void {
        const moved = Number.isNaN(this.x) || dt <= 0 ? 0 : Math.hypot(x - this.x, y - this.y);
        const follow = 1 - Math.exp(-dt / WAKE.smoothing);
        this.vx += ((moved > 0 ? (x - this.x) / dt : 0) - this.vx) * follow;
        this.vy += ((moved > 0 ? (y - this.y) / dt : 0) - this.vy) * follow;
        this.x = x;
        this.y = y;

        for (const swirl of this.swirls) swirl.age += dt;
        this.swirls = this.swirls.filter(swirl => swirl.age < WAKE.swirlLife);
        this.sinceSwirl += moved;
        const speed = Math.hypot(this.vx, this.vy);
        if (this.sinceSwirl >= WAKE.swirlSpacing && speed > WAKE.minSpeed) {
            this.sinceSwirl = 0;
            this.side = -this.side;
            // Turning the way the orb dragged that side along
            this.swirls.push({
                x: x - this.vy / speed * this.side * WAKE.swirlOffset, y: y + this.vx / speed * this.side * WAKE.swirlOffset,
                spin: speed * WAKE.swirlShare * this.side, age: 0,
            });
        }
        this.updateBounds(speed);
    }

    get active(): boolean {
        return this.bounds.minX < this.bounds.maxX;
    }

    /** Adds up the air's velocity at (x, y) into `out`. */
    velocityAt(x: number, y: number, out: { x: number; y: number }): void {
        // Curl of `(velocity x offset) * exp(-r^2 / 2 size^2)`: with the orb at its center, back along its sides
        const size = WAKE.pushSize;
        let dx = x - this.x;
        let dy = y - this.y;
        const fall = Math.exp(-(dx * dx + dy * dy) / (2 * size * size)) * WAKE.pushShare;
        const cross = (this.vx * dy - this.vy * dx) / (size * size);
        out.x = (this.vx - cross * dy) * fall;
        out.y = (this.vy + cross * dx) * fall;

        const core = WAKE.swirlSize;
        for (const swirl of this.swirls) {
            dx = (x - swirl.x) / core;
            dy = (y - swirl.y) / core;
            const distanceSq = dx * dx + dy * dy;
            if (distanceSq > REACH * REACH) continue;
            const turn = swirl.spin * (1 - swirl.age / WAKE.swirlLife) * Math.exp(0.5 * (1 - distanceSq));
            out.x += dy * turn;
            out.y -= dx * turn;
        }
    }

    private updateBounds(speed: number): void {
        const { bounds } = this;
        bounds.minX = bounds.minY = Infinity;
        bounds.maxX = bounds.maxY = -Infinity;
        const include = (x: number, y: number, reach: number) => {
            bounds.minX = Math.min(bounds.minX, x - reach);
            bounds.maxX = Math.max(bounds.maxX, x + reach);
            bounds.minY = Math.min(bounds.minY, y - reach);
            bounds.maxY = Math.max(bounds.maxY, y + reach);
        };
        if (speed > WAKE.minSpeed) include(this.x, this.y, WAKE.pushSize * REACH);
        for (const swirl of this.swirls) include(swirl.x, swirl.y, WAKE.swirlSize * REACH);
    }
}
