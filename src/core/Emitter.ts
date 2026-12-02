/**
 * Typed multi-subscriber event (pure: no PIXI / DOM). Replaces single-slot `onX(cb)` fields, where a second
 * subscriber silently replaced the first.
 *
 * - `on()` returns an idempotent unsubscribe function; subscribing the same function twice gives two entries.
 * - Copy-on-write: `on()` and unsubscribing replace the entry array, so `emit()` walks the array it started
 *   with and allocates nothing.
 * - Unsubscribing during an emit skips that listener if it has not run yet; a listener added during an emit
 *   first runs on the next one.
 * - A throwing listener propagates (the remaining listeners of that emit do not run).
 */
export type Unsubscribe = () => void;

interface Entry<T> {
    readonly fn: (value: T) => void;
    active: boolean;
}

export class Emitter<T = void> {
    private entries: readonly Entry<T>[] = [];

    on(listener: (value: T) => void): Unsubscribe {
        const entry: Entry<T> = { fn: listener, active: true };
        this.entries = [...this.entries, entry];
        return () => {
            if (!entry.active) return;
            entry.active = false;
            this.entries = this.entries.filter(e => e !== entry);
        };
    }

    emit(value: T): void {
        const entries = this.entries;
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (entry.active) entry.fn(value);
        }
    }
}
