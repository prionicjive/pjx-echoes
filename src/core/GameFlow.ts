/**
 * Pure session / flow state machine for the World (no PIXI, DOM, GSAP or Config imports).
 *
 * One `phase` replaces the old hand-synced flags (`transitioning`, `coverReady`, `pendingReset`,
 * `physicsHeld`), plus the tutorial-room index, the Sentry progress of the current cave and the
 * one-shot `?seed=` / `?debug&depth=` overrides. Every transition is a method that returns `false` (and changes
 * nothing) when called from the wrong phase, so overlapping requests (a second exit contact,
 * opening the menu mid-transition, ...) are refused in one place.
 *
 *   boot ──startPlay──▶ playing ◀──startPlay── menu
 *                         │  ▲ └──pauseForMenu──▲
 *     requestExit / requestDeath  revealComplete
 *                         ▼  │
 *   exitPending | deathPending ─beginTransition─▶ covering ─coverComplete─▶ covered ─takeSwap─▶ revealing
 *
 * An exit leads on (next tutorial room or the next depth); a death (the player's light went out) restarts the same
 * cave: `takeSwap()` keeps the tutorial index and re-arms the seed / depth overrides with that cave's.
 * startTutorial / leaveTutorial are only accepted while the intro is open (boot or menu).
 */

export type FlowPhase =
    /** Intro open at startup: input locked, physics held. */
    | 'boot'
    /** Normal play: input unlocked. */
    | 'playing'
    /** Exit contact registered during world.step(); the transition starts right after the step. */
    | 'exitPending'
    /** The player's light went out (judged after the physics steps); the restart cover starts this frame. */
    | 'deathPending'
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
    | { kind: 'tutorial'; index: number }
    /** `handoff`: true when leaving the last tutorial room for normal procedural play. */
    | { kind: 'depth'; handoff: boolean };

/** What the running transition does: lead on to the next level, or rebuild the current one. */
type TransitionKind = 'exit' | 'restart';

/** A procedural cave as built: rebuilding from it reproduces the cave (`World.buildLevel` takes the overrides). */
export interface CaveKey {
    seed: string;
    depth: number;
}

export type SentryPickupResult = 'ignored' | 'counted' | 'completed';

/** Sentry pickups of the current cave (HUD pips). */
export interface SentryProgress {
    collected: number;
    target: number;
}

export interface GameFlowOptions {
    /** Number of hand-crafted tutorial rooms (Config.Tutorial.rooms.length). */
    tutorialRoomCount: number;
    /** Optional `?seed=` override, consumed by the first procedural level only. */
    seedOverride?: string | null;
    /**
     * Optional `?debug&depth=` override (`DebugSetup.depthOverride`), consumed by the first procedural level only.
     * Never saved; anything but a positive integer is ignored.
     */
    depthOverride?: number | null;
    /** Depth of the cave link the page was opened on (`CaveLink`): the visit goes on from it (`linkedNextDepth`). */
    linkDepth?: number | null;
}

export class GameFlow {
    private _phase: FlowPhase = 'boot';
    private _tutorialIndex: number | null = null;
    private readonly tutorialRoomCount: number;
    private seedOverride: string | null;
    private depthOverride: number | null;
    /** The next procedural cave's depth on a visit that began with a cave link; null otherwise. */
    private _linkedNextDepth: number | null;
    private _transitionKind: TransitionKind | null = null;
    /** The procedural cave a light-out restart rebuilds (null in tutorial rooms). */
    private restartCave: CaveKey | null = null;

    private sentriesCollected = 0;
    private sentryTarget = 0;

    private lockListener: ((locked: boolean) => void) | null = null;

    constructor(options: GameFlowOptions) {
        if (!Number.isInteger(options.tutorialRoomCount) || options.tutorialRoomCount < 0) {
            throw new Error('tutorialRoomCount must be a non-negative integer');
        }
        this.tutorialRoomCount = options.tutorialRoomCount;
        this.seedOverride = options.seedOverride || null;
        this.depthOverride = GameFlow.validDepth(options.depthOverride);
        this._linkedNextDepth = GameFlow.validDepth(options.linkDepth);
    }

    /** A positive integer depth, else null. */
    private static validDepth(depth: number | null | undefined): number | null {
        return typeof depth === 'number' && Number.isInteger(depth) && depth >= 1 ? depth : null;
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

    /**
     * Normal play only: the sting shake, the Stalker's sting and AI, the light's fade (exits and deaths have their own
     * `requestExit()` / `requestDeath()` phase checks).
     */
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

    /** The running transition's kind, from the exit or death request until the reveal ends; null otherwise. */
    get transitionKind(): TransitionKind | null {
        return this._transitionKind;
    }

    /** Index (0-based) of the tutorial room being played, or null in normal procedural play. */
    get tutorialIndex(): number | null {
        return this._tutorialIndex;
    }

    /** Current tutorial room as { index (0-based), total }, or null in normal play. */
    tutorialProgress(): { index: number; total: number } | null {
        return this._tutorialIndex === null ? null : { index: this._tutorialIndex, total: this.tutorialRoomCount };
    }

    /** The level an exit from the current one would lead to (drives the transition card). */
    nextLevel(): NextLevel {
        if (this._tutorialIndex === null) return { kind: 'depth', handoff: false };
        const next = this._tutorialIndex + 1;
        return next < this.tutorialRoomCount ? { kind: 'tutorial', index: next } : { kind: 'depth', handoff: true };
    }

    /** The level currently loaded (or to build on a rebuild): a tutorial room or a procedural depth. */
    currentLevel(): NextLevel {
        return this._tutorialIndex === null ? { kind: 'depth', handoff: false } : { kind: 'tutorial', index: this._tutorialIndex };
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

    /**
     * Depth of the next procedural cave on a visit that began with a cave link: the link's depth, then one deeper per
     * cave exited. Never saved. Null without a link (the saved progress decides).
     */
    get linkedNextDepth(): number | null {
        return this._linkedNextDepth;
    }

    /** Subscribe to input lock/unlock. Fires only when the locked state actually changes. */
    onInputLockChanged(cb: ((locked: boolean) => void) | null): void {
        this.lockListener = cb;
    }

    // ------------------------------------------------------------------
    // Intro / menu
    // ------------------------------------------------------------------

    /** Intro dismissed (Play / Tutorial / Skip / Resume): boot | menu -> playing. */
    startPlay(): boolean {
        if (this._phase !== 'boot' && this._phase !== 'menu') return false;
        return this.setPhase('playing');
    }

    /** HUD Title button: playing -> menu. Refused during an exit or transition. */
    pauseForMenu(): boolean {
        if (this._phase !== 'playing') return false;
        return this.setPhase('menu');
    }

    /** Tutorial pressed while the intro is open: Room 1. The caller rebuilds the (frozen) cave. */
    startTutorial(): boolean {
        if (!this.isIntroOpen() || this.tutorialRoomCount === 0) return false;
        this._tutorialIndex = 0;
        return true;
    }

    /** "Skip tutorial" while the intro is open: back to procedural play. The caller rebuilds the cave. */
    leaveTutorial(): boolean {
        if (!this.isIntroOpen() || this._tutorialIndex === null) return false;
        this._tutorialIndex = null;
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
        this._transitionKind = 'exit';
        if (this._linkedNextDepth !== null && this._tutorialIndex === null) this._linkedNextDepth++;
        return this.setPhase('exitPending');
    }

    /**
     * The player's light went out (judged after the physics steps): playing -> deathPending. Refused anywhere else, so
     * an exit taken in the same frame wins. `cave` is the procedural cave to rebuild (kept only outside tutorial,
     * where the room index already says it); an empty seed or a bad depth drops it. True exactly once per death.
     */
    requestDeath(cave: CaveKey | null): boolean {
        if (this._phase !== 'playing') return false;
        const depth = GameFlow.validDepth(cave?.depth);
        this.restartCave = this._tutorialIndex === null && cave && cave.seed && depth !== null ? { seed: cave.seed, depth } : null;
        this._transitionKind = 'restart';
        return this.setPhase('deathPending');
    }

    /** After the physics steps: exitPending | deathPending -> covering (the caller fades the overlay in). */
    beginTransition(): boolean {
        if (this._phase !== 'exitPending' && this._phase !== 'deathPending') return false;
        return this.setPhase('covering');
    }

    /** Overlay fully opaque: covering -> covered. */
    coverComplete(): boolean {
        if (this._phase !== 'covering') return false;
        return this.setPhase('covered');
    }

    /**
     * Swap time: covered -> revealing. Returns the level to build, or null when not covered.
     * - Exit: advances tutorial (next room, or null after the last one, handing off to procedural play).
     * - Restart: the current level again. The tutorial index stays; a procedural cave's seed and depth are re-armed
     *   as the one-shot overrides, so the next build reproduces it.
     */
    takeSwap(): NextLevel | null {
        if (this._phase !== 'covered') return null;
        let next: NextLevel;
        if (this._transitionKind === 'restart') {
            next = this.currentLevel();
            if (this.restartCave) {
                this.seedOverride = this.restartCave.seed;
                this.depthOverride = this.restartCave.depth;
                this.restartCave = null;
            }
        } else {
            next = this.nextLevel();
            this._tutorialIndex = next.kind === 'tutorial' ? next.index : null;
        }
        this.setPhase('revealing');
        return next;
    }

    /** Overlay faded out on the new level: revealing -> playing. */
    revealComplete(): boolean {
        if (this._phase !== 'revealing') return false;
        this._transitionKind = null;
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

    /** Sentries counted this cave (allocation-free, read every frame by the onboarding coach). */
    get sentriesCollectedCount(): number {
        return this.sentriesCollected;
    }

    /** This cave's Sentry target (0: no map reveal here). */
    get sentryTargetCount(): number {
        return this.sentryTarget;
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
