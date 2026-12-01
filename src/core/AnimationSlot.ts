// Pure (no gsap / DOM): one in-flight animation per overlay, and every caller's promise settles.

/** Anything that can be stopped early, e.g. a gsap timeline. */
export interface Killable { kill(): void }

interface Entry { handle: Killable | null; resolve: (finished: boolean) => void }

/**
 * Holds at most one in-flight animation. Starting another (or `cancel()`) kills the current one and resolves
 * its promise with `false`, so callers awaiting a superseded animation are never left hanging. A killed gsap
 * timeline never fires its onComplete, which is how the promise used to dangle.
 *
 * The boolean lets the owner skip a finishing side effect (e.g. hide-on-complete) when it was superseded,
 * so it can't clobber the newer animation.
 */
export class AnimationSlot {
    private current: Entry | null = null;

    /**
     * `start` builds and starts the animation, calling `onComplete` when it finishes, and returns its handle.
     * Resolves `true` when it finished, `false` when it was superseded or cancelled.
     */
    run(start: (onComplete: () => void) => Killable): Promise<boolean> {
        this.cancel();
        return new Promise<boolean>(resolve => {
            const entry: Entry = { handle: null, resolve };
            this.current = entry;
            const handle = start(() => {
                // A late callback from an animation that was already superseded must not clear the newer one
                if (this.current === entry) this.current = null;
                resolve(true);
            });
            if (this.current === entry) entry.handle = handle; // Not if it completed synchronously
        });
    }

    /** Kills the in-flight animation, if any, and resolves its promise with `false`. */
    cancel(): void {
        const entry = this.current;
        if (!entry) return;
        this.current = null;
        entry.handle?.kill();
        entry.resolve(false);
    }
}
