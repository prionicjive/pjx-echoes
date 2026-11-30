/**
 * Ordered attach/detach of everything bound to one level (pure: no PIXI / Planck / DOM).
 *
 * `attach()` runs the steps in list order; `detach()` runs them in reverse, so a step can rely on
 * everything listed before it during attach and is torn down before those steps go away. World owns the
 * list (see `World.buildLevelLifecycle`); the order there is the single source of truth for setup and
 * teardown order.
 */

/** The live level and player handed to every level-bound subsystem on attach. */
export interface LevelSession<L, P> {
    level: L;
    player: P;
}

/** A subsystem that holds references to the current level / player between attach and detach. */
export interface LevelBound<L, P> {
    attach(session: LevelSession<L, P>): void;
    detach(): void;
}

export interface LifecycleStep {
    readonly name: string;
    attach(): void;
    detach(): void;
}

export class LevelLifecycle {
    private attached = false;

    constructor(private readonly steps: readonly LifecycleStep[]) {
        const names = new Set<string>();
        for (const step of steps) {
            if (names.has(step.name)) throw new Error(`Duplicate lifecycle step "${step.name}"`);
            names.add(step.name);
        }
    }

    isAttached(): boolean {
        return this.attached;
    }

    /** Step names in attach order (detach is the reverse). */
    order(): string[] {
        return this.steps.map(s => s.name);
    }

    /** Runs every step's attach in order. Throws if already attached. */
    attach(): void {
        if (this.attached) throw new Error('LevelLifecycle.attach() called while already attached');
        this.attached = true;
        for (const step of this.steps) step.attach();
    }

    /** Runs every step's detach in reverse order. Throws if not attached. */
    detach(): void {
        if (!this.attached) throw new Error('LevelLifecycle.detach() called while not attached');
        for (let i = this.steps.length - 1; i >= 0; i--) this.steps[i].detach();
        this.attached = false;
    }

    /** Detach then attach (a level reset). `between` runs once everything is detached (dev leak sampling). */
    rebuild(between?: () => void): void {
        this.detach();
        between?.();
        this.attach();
    }
}
