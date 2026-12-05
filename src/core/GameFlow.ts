/**
 * Pure session / flow state machine for the World (no PIXI, DOM, GSAP or Config imports).
 *
 * One `phase` replaces the old hand-synced flags (`transitioning`, `coverReady`, `pendingReset`,
 * `physicsHeld`), plus the practice-room index, the Sentry progress of the current cave and the
 * one-shot `?seed=` / `?debug&depth=` overrides. Every transition is a method that returns `false` (and changes
 * nothing) when called from the wrong phase, so overlapping requests (a second exit contact,
 * opening the menu mid-transition, ...) are refused in one place.
 *
 *   boot ──startPlay──▶ playing ◀──startPlay── menu
 *                         │  ▲ └──pauseForMenu──▲
 *               requestExit  revealComplete
 *                         ▼  │
 *   exitPending ─beginExitTransition─▶ covering ─coverComplete─▶ covered ─takeSwap─▶ revealing
 *
 * startPractice / leavePractice are only accepted while the intro is open (boot or menu).
 */

export type FlowPhase =
    /** Intro open at startup: input locked, physics held. */
    | 'boot'
    /** Normal play: input unlocked. */
    | 'playing'
    /** Exit contact registered during world.step(); the transition starts right after the step. */
    | 'exitPending'
    /** Transition overlay fading in. */
    | 'covering'
    /** Overlay fully opaque: swap the level this frame. */
    | 'covered'
    /** New level built; hold, then overlay fading out. */
    | 'revealing'
    /** Intro re-opened mid-cave (HUD Title button): input locked, physics held. */
    | 'menu';

/** The level about to be entered, as data (World turns it into the transition card / build call). */
export type NextLevel =
    | { kind: 'practice'; index: number }
    /** `handoff`: true when leaving the last practice room for normal procedural play. */
    | { kind: 'depth'; handoff: boolean };

export type SentryPickupResult = 'ignored' | 'counted' | 'completed';

/** Sentry pickups of the current cave (HUD pips). */
export interface SentryProgress {
    collected: number;
    target: number;
}

export interface GameFlowOptions {
    /** Number of hand-crafted practice rooms (Config.Practice.rooms.length). */
    practiceRoomCount: number;
    /** Optional `?seed=` override, consumed by the first procedural level only. */
    seedOverride?: string | null;
    /**
     * Optional `?debug&depth=` override (`DebugSetup.depthOverride`), consumed by the first procedural level only.
     * Never saved; anything but a positive integer is ignored.
     */
    depthOverride?: number | null;
}

export class GameFlow {
    private _phase: FlowPhase = 'boot';
    private _practiceIndex: number | null = null;
    private readonly practiceRoomCount: number;
    private seedOverride: string | null;
    private depthOverride: number | null;

    private sentriesCollected = 0;
    private sentryTarget = 0;

    private lockListener: ((locked: boolean) => void) | null = null;

    constructor(options: GameFlowOptions) {
        if (!Number.isInteger(options.practiceRoomCount) || options.practiceRoomCount < 0) {
            throw new Error('practiceRoomCount must be a non-negative integer');
        }
        this.practiceRoomCount = options.practiceRoomCount;
        this.seedOverride = options.seedOverride || null;
        const depth = options.depthOverride;
        this.depthOverride = typeof depth === 'number' && Number.isInteger(depth) && depth >= 1 ? depth : null;
    }

    // ------------------------------------------------------------------
    // Queries
    // ------------------------------------------------------------------

    get phase(): FlowPhase {
        return this._phase;
    }

    /** True while input is discarded: everything except normal play. */
    isInputLocked(): boolean {
        return this._phase !== 'playing';
    }

    /** Physics is frozen only while the intro is open (boot or menu); it keeps stepping during transitions. */
    isPhysicsHeld(): boolean {
        return this._phase === 'boot' || this._phase === 'menu';
    }

    /** The Anti shake only plays during normal play (exits have their own `requestExit()` phase check). */
    acceptsGameplayEvents(): boolean {
        return this._phase === 'playing';
    }

    /**
     * Sentry pickups count during normal play and while the new cave fades in (`revealing`): physics already steps
     * there, so a Sentry that bounces into the idle player behind the card is consumed and must be counted, or the
     * cave's target (clamped to the Sentries that spawned) could become unreachable. The old cave behind the cover
     * (`exitPending`, `covering`, `covered`) and the intro (`boot`, `menu`) never count.
     */
    acceptsPickups(): boolean {
        return this._phase === 'playing' || this._phase === 'revealing';
    }

    /** Index (0-based) of the practice room being played, or null in normal procedural play. */
    get practiceIndex(): number | null {
        return this._practiceIndex;
    }

    /** Current practice room as { index (0-based), total }, or null in normal play. */
    practiceProgress(): { index: number; total: number } | null {
        return this._practiceIndex === null ? null : { index: this._practiceIndex, total: this.practiceRoomCount };
    }

    /** The level an exit from the current one would lead to (drives the transition card). */
    nextLevel(): NextLevel {
        if (this._practiceIndex === null) return { kind: 'depth', handoff: false };
        const next = this._practiceIndex + 1;
        return next < this.practiceRoomCount ? { kind: 'practice', index: next } : { kind: 'depth', handoff: true };
    }

    /** The level currently loaded (or to build on a rebuild): a practice room or a procedural depth. */
    currentLevel(): NextLevel {
        return this._practiceIndex === null ? { kind: 'depth', handoff: false } : { kind: 'practice', index: this._practiceIndex };
    }

    /** Returns the `?seed=` override once (first procedural level), then null. */
    takeSeedOverride(): string | null {
        const seed = this.seedOverride;
        this.seedOverride = null;
        return seed;
    }

    /**
     * Returns the `?debug&depth=` override once (first procedural level, taken with the seed override), then null.
     * With `?seed=` it makes a cave reproducible on any device, whatever that device's saved progress is.
     */
    takeDepthOverride(): number | null {
        const depth = this.depthOverride;
        this.depthOverride = null;
        return depth;
    }

    /** Subscribe to input lock/unlock. Fires only when the locked state actually changes. */
    onInputLockChanged(cb: ((locked: boolean) => void) | null): void {
        this.lockListener = cb;
    }

    // ------------------------------------------------------------------
    // Intro / menu
    // ------------------------------------------------------------------

    /** Intro dismissed (Play / Practice / Skip / Resume): boot | menu -> playing. */
    startPlay(): boolean {
        if (this._phase !== 'boot' && this._phase !== 'menu') return false;
        return this.setPhase('playing');
    }

    /** HUD Title button: playing -> menu. Refused during an exit or transition. */
    pauseForMenu(): boolean {
        if (this._phase !== 'playing') return false;
        return this.setPhase('menu');
    }

    /** Practice pressed while the intro is open: Room 1. The caller rebuilds the (frozen) cave. */
    startPractice(): boolean {
        if (!this.isIntroOpen() || this.practiceRoomCount === 0) return false;
        this._practiceIndex = 0;
        return true;
    }

    /** "Skip practice" while the intro is open: back to procedural play. The caller rebuilds the cave. */
    leavePractice(): boolean {
        if (!this.isIntroOpen() || this._practiceIndex === null) return false;
        this._practiceIndex = null;
        return true;
    }

    // ------------------------------------------------------------------
    // Level exit / transition
    // ------------------------------------------------------------------

    /**
     * Exit contact (called from inside the physics step): playing -> exitPending.
     * Returns true exactly once per exit, so the caller records the level / plays the SFX only then.
     */
    requestExit(): boolean {
        if (this._phase !== 'playing') return false;
        return this.setPhase('exitPending');
    }

    /** After world.step(): exitPending -> covering (the caller fades the overlay in). */
    beginExitTransition(): boolean {
        if (this._phase !== 'exitPending') return false;
        return this.setPhase('covering');
    }

    /** Overlay fully opaque: covering -> covered. */
    coverComplete(): boolean {
        if (this._phase !== 'covering') return false;
        return this.setPhase('covered');
    }

    /**
     * Swap time: covered -> revealing. Advances practice (next room, or null after the last one, handing
     * off to procedural play) and returns the level to build, or null when not covered.
     */
    takeSwap(): NextLevel | null {
        if (this._phase !== 'covered') return null;
        const next = this.nextLevel();
        this._practiceIndex = next.kind === 'practice' ? next.index : null;
        this.setPhase('revealing');
        return next;
    }

    /** Overlay faded out on the new level: revealing -> playing. */
    revealComplete(): boolean {
        if (this._phase !== 'revealing') return false;
        return this.setPhase('playing');
    }

    // ------------------------------------------------------------------
    // Sentry progress (per cave, never persisted)
    // ------------------------------------------------------------------

    /** New cave: resets the count and sets the target (clamp it to the Sentries that spawned first). */
    beginCave(target: number): void {
        this.sentriesCollected = 0;
        this.sentryTarget = Math.max(0, Math.floor(target));
    }

    /** Clears the cave's Sentry progress (level teardown). */
    endCave(): void {
        this.sentriesCollected = 0;
        this.sentryTarget = 0;
    }

    /**
     * A first-time Sentry pickup. 'completed' is returned exactly once per cave (trigger the map reveal);
     * pickups outside `acceptsPickups()` (normal play or the new cave fading in), with no target, or past the target
     * are 'ignored'.
     */
    recordSentryPickup(): SentryPickupResult {
        if (!this.acceptsPickups()) return 'ignored';
        if (this.sentryTarget <= 0 || this.sentriesCollected >= this.sentryTarget) return 'ignored';
        this.sentriesCollected++;
        return this.sentriesCollected >= this.sentryTarget ? 'completed' : 'counted';
    }

    sentryProgress(): SentryProgress {
        return { collected: this.sentriesCollected, target: this.sentryTarget };
    }

    // ------------------------------------------------------------------

    private isIntroOpen(): boolean {
        return this._phase === 'boot' || this._phase === 'menu';
    }

    private setPhase(next: FlowPhase): true {
        const wasLocked = this.isInputLocked();
        this._phase = next;
        const locked = this.isInputLocked();
        if (locked !== wasLocked) this.lockListener?.(locked);
        return true;
    }
}
