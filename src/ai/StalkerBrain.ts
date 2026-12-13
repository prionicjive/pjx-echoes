// Pure Stalker AI (no PIXI / Planck / DOM, no Math.random). Positions and line of sight in, a desired velocity out.
//
// The pursuit behaviour is a swappable `PursuitStrategy`:
// - 'senses' (default): idles and wanders until it sees the player or hears a LIDAR pulse, hunts the last known spot
//   along the nav grid, holds there ('search'), and gives up after `giveUpSeconds` without contact.
// - 'alwaysKnows': hunts the live player position all the time (the `?debug` alternate).
// `StalkerBrain` wraps a strategy with what every strategy shares: the stun after a LIDAR hit, the retreat after a
// sting (one touch, one sting) and stuck detection. The entity runs it once per fixed physics step.
import { StalkerConfig, type StalkerTuning } from '../config/StalkerConfig';
import type { Point } from '../utils/types';
import type { NavPath } from './NavGrid';

export type StalkerStrategyName = 'senses' | 'alwaysKnows';
type PursuitMode = 'idle' | 'hunt' | 'search';
export type StalkerMode = PursuitMode | 'stunned' | 'retreat';

/** What the Stalker knows this step (meters, m/s). */
export interface StalkerView {
    x: number;
    y: number;
    vx: number;
    vy: number;
    playerX: number;
    playerY: number;
    /** A clear line to the player within sight range (the entity raycasts it). */
    playerVisible: boolean;
}

/** Desired velocity, m/s. */
export interface Steer {
    vx: number;
    vy: number;
}

export interface PursuitStrategy {
    readonly name: StalkerStrategyName;
    readonly mode: PursuitMode;
    /** A noise or hit at (x, y), meters: hunt there (strategies that track the player anyway ignore it). */
    alert(x: number, y: number): void;
    /** Desired velocity for this step. */
    step(view: Readonly<StalkerView>, dt: number, nav: NavPath, lookAhead: number, out: Steer): void;
}

type MoveResult = 'moving' | 'arrived' | 'unreachable';

/** Steers toward (tx, ty) along the nav grid at `speed`. Zero velocity when arrived or unreachable. */
function moveToward(
    view: Readonly<StalkerView>, tx: number, ty: number, speed: number, nav: NavPath, lookAhead: number,
    arriveRadius: number, aim: Point, out: Steer,
): MoveResult {
    out.vx = 0;
    out.vy = 0;
    if (Math.hypot(tx - view.x, ty - view.y) <= arriveRadius) return 'arrived';
    if (!nav.steerTarget(view.x, view.y, tx, ty, lookAhead, aim)) return 'unreachable';
    const dx = aim.x - view.x, dy = aim.y - view.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-9) {
        out.vx = (dx / len) * speed;
        out.vy = (dy / len) * speed;
    }
    return 'moving';
}

class SensesStrategy implements PursuitStrategy {
    readonly name = 'senses';
    private _mode: PursuitMode = 'idle';
    private targetX = 0;
    private targetY = 0;
    /** Seconds since it last saw or heard the player. */
    private sinceContact = 0;
    private hasWanderTarget = false;
    private wanderX = 0;
    private wanderY = 0;
    private wanderTimer = 0;
    private readonly aim: Point = { x: 0, y: 0 };

    constructor(private readonly random: () => number, private readonly cfg: StalkerTuning) {}

    get mode(): PursuitMode {
        return this._mode;
    }

    alert(x: number, y: number): void {
        this._mode = 'hunt';
        this.targetX = x;
        this.targetY = y;
        this.sinceContact = 0;
    }

    step(view: Readonly<StalkerView>, dt: number, nav: NavPath, lookAhead: number, out: Steer): void {
        const { senses, speed } = this.cfg;
        if (view.playerVisible) {
            this.alert(view.playerX, view.playerY);
        } else if (this._mode !== 'idle') {
            this.sinceContact += dt;
            if (this.sinceContact >= senses.giveUpSeconds) {
                this._mode = 'idle';
                this.hasWanderTarget = false;
            }
        }

        if (this._mode === 'hunt') {
            const result = moveToward(view, this.targetX, this.targetY, speed.hunt, nav, lookAhead, senses.arriveRadius, this.aim, out);
            // At the last known spot without sight of the player: hold and listen. Unreachable (behind a closed gate):
            // hold too, never ram the gate.
            if (result === 'arrived' && !view.playerVisible) this._mode = 'search';
            return;
        }
        if (this._mode === 'search') {
            out.vx = 0;
            out.vy = 0;
            return;
        }
        this.wander(view, dt, nav, lookAhead, out);
    }

    private wander(view: Readonly<StalkerView>, dt: number, nav: NavPath, lookAhead: number, out: Steer): void {
        const { wander, speed, senses } = this.cfg;
        out.vx = 0;
        out.vy = 0;
        if (wander.radiusTiles <= 0) return;
        this.wanderTimer -= dt;
        if (!this.hasWanderTarget || this.wanderTimer <= 0) {
            this.wanderTimer = wander.retargetSeconds;
            this.hasWanderTarget = nav.randomOpenNear(view.x, view.y, wander.radiusTiles, this.random, this.aim);
            this.wanderX = this.aim.x;
            this.wanderY = this.aim.y;
            if (!this.hasWanderTarget) return;
        }
        const result = moveToward(view, this.wanderX, this.wanderY, speed.wander, nav, lookAhead, senses.arriveRadius, this.aim, out);
        if (result !== 'moving') this.hasWanderTarget = false;
    }
}

class AlwaysKnowsStrategy implements PursuitStrategy {
    readonly name = 'alwaysKnows';
    readonly mode = 'hunt';
    private readonly aim: Point = { x: 0, y: 0 };

    constructor(private readonly cfg: StalkerTuning) {}

    alert(): void {
        // Already knows where the player is
    }

    step(view: Readonly<StalkerView>, _dt: number, nav: NavPath, lookAhead: number, out: Steer): void {
        const { speed, senses } = this.cfg;
        moveToward(view, view.playerX, view.playerY, speed.hunt, nav, lookAhead, senses.arriveRadius, this.aim, out);
    }
}

export function createStrategy(name: StalkerStrategyName, random: () => number, cfg: StalkerTuning = StalkerConfig): PursuitStrategy {
    return name === 'alwaysKnows' ? new AlwaysKnowsStrategy(cfg) : new SensesStrategy(random, cfg);
}

/**
 * New velocity after one step of steering from (vx, vy) toward the desired (dvx, dvy), changing by at most
 * `maxAccel * dt`. Writes and returns `out`.
 */
export function steerVelocity(vx: number, vy: number, dvx: number, dvy: number, maxAccel: number, dt: number, out: Steer): Steer {
    let ax = dvx - vx, ay = dvy - vy;
    const len = Math.hypot(ax, ay);
    const max = maxAccel * dt;
    if (len > max && len > 0) {
        ax *= max / len;
        ay *= max / len;
    }
    out.vx = vx + ax;
    out.vy = vy + ay;
    return out;
}

/** Speed (m/s) below which a Stalker that wants to move counts toward being stuck. */
const STUCK_SPEED = 0.25;
/** Desired speed (m/s) above which it "wants to move". */
const WANTS_TO_MOVE = 0.5;

export class StalkerBrain {
    private strategy: PursuitStrategy;
    private stunTimer = 0;
    private retreatTimer = 0;
    private stuckTimer = 0;
    private lastDesiredSpeed = 0;

    constructor(name: StalkerStrategyName, private readonly random: () => number, private readonly cfg: StalkerTuning = StalkerConfig) {
        this.strategy = createStrategy(name, random, cfg);
    }

    get strategyName(): StalkerStrategyName {
        return this.strategy.name;
    }

    get mode(): StalkerMode {
        if (this.stunTimer > 0) return 'stunned';
        if (this.retreatTimer > 0) return 'retreat';
        return this.strategy.mode;
    }

    get stunned(): boolean {
        return this.stunTimer > 0;
    }

    /** Swaps the pursuit behaviour (a fresh strategy: it forgets its target). No-op when already running `name`. */
    setStrategy(name: StalkerStrategyName): void {
        if (this.strategy.name !== name) this.strategy = createStrategy(name, this.random, this.cfg);
    }

    /** A LIDAR pulse fired at (ox, oy) while the Stalker is at (x, y). True when it was close enough to hear it. */
    heard(ox: number, oy: number, x: number, y: number): boolean {
        if (Math.hypot(ox - x, oy - y) > this.cfg.senses.hearRange) return false;
        this.strategy.alert(ox, oy);
        return true;
    }

    /** Hit by a LIDAR pulse fired at (ox, oy): stunned, then it hunts the shooter's spot. */
    hitBy(ox: number, oy: number): void {
        this.stunTimer = this.cfg.lidarHit.stunSeconds;
        this.strategy.alert(ox, oy);
    }

    /** It touched the player. True when that is a sting (it then retreats); false while it is still retreating. */
    touched(): boolean {
        if (this.retreatTimer > 0) return false;
        this.retreatTimer = this.cfg.touch.retreatSeconds;
        return true;
    }

    /**
     * Desired velocity for one fixed physics step. `speedScale` multiplies the pursuit (hunt and wander) speed,
     * never the retreat; `StalkerConfig.pursuitSpeedScale` unless the `?debug` A/B plays another.
     */
    step(view: Readonly<StalkerView>, dt: number, nav: NavPath, out: Steer, speedScale = this.cfg.pursuitSpeedScale): Steer {
        if (this.stunTimer > 0) this.stunTimer = Math.max(0, this.stunTimer - dt);
        if (this.retreatTimer > 0) this.retreatTimer = Math.max(0, this.retreatTimer - dt);

        // Stuck: it wanted to move last step but barely did
        const speed = Math.hypot(view.vx, view.vy);
        this.stuckTimer = this.lastDesiredSpeed > WANTS_TO_MOVE && speed < STUCK_SPEED ? this.stuckTimer + dt : 0;

        out.vx = 0;
        out.vy = 0;
        if (this.stunTimer > 0) {
            this.lastDesiredSpeed = 0;
            return out;
        }
        if (this.retreatTimer > 0) {
            const dx = view.x - view.playerX, dy = view.y - view.playerY;
            const len = Math.hypot(dx, dy);
            if (len > 1e-9) {
                out.vx = (dx / len) * this.cfg.speed.retreat;
                out.vy = (dy / len) * this.cfg.speed.retreat;
            }
        } else {
            const stuck = this.stuckTimer >= this.cfg.nav.stuckSeconds;
            this.strategy.step(view, dt, nav, stuck ? 1 : this.cfg.nav.lookAheadTiles, out);
            out.vx *= speedScale;
            out.vy *= speedScale;
        }
        this.lastDesiredSpeed = Math.hypot(out.vx, out.vy);
        return out;
    }
}
