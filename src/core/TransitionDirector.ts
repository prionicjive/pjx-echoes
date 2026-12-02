import gsap from 'gsap';
import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import { transitionCard } from './FlowLabels.ts';
import type { GameFlow } from './GameFlow.ts';
import type { TransitionOverlay } from './TransitionOverlay.ts';

export interface TransitionDirectorDeps {
    flow: GameFlow;
    overlay: TransitionOverlay;
    audio: AudioManager;
    /** Depth of the cave being entered (for the card). */
    currentDepth(): number;
    /** Rebuild the level the flow now points at (runs while the overlay is fully opaque). */
    swapLevel(): void;
    /** The overlay has faded out on the new level, just before input unlocks (drop buffered input). */
    onRevealed(): void;
}

/**
 * Level-exit transition sequencing on top of `GameFlow` and the DOM `TransitionOverlay`:
 * `exitPending` → covering (music ducks, card fades in) → covered → level swap → revealing (hold, music
 * restores, overlay fades out) → playing. GameFlow refuses out-of-phase calls, so overlapping requests are
 * harmless.
 */
export class TransitionDirector {
    constructor(private readonly deps: TransitionDirectorDeps) {}

    /**
     * Call once per frame right after `world.step()` (an exit contact from inside the step starts the cover).
     * Returns true when the level was swapped this frame: the old level is gone, so skip the rest of the frame.
     */
    afterPhysicsStep(): boolean {
        const { flow } = this.deps;
        if (flow.beginExitTransition()) void this.cover();

        // Overlay is fully opaque: swap the level out of sight. takeSwap() advances practice first
        // (next room, or hand off to normal procedural play after the last one).
        if (flow.takeSwap()) {
            this.deps.swapLevel();
            void this.reveal();
            return true;
        }
        return false;
    }

    /**
     * Level exit (input already locked by the flow): fade in; the swap happens in afterPhysicsStep() once covered.
     * A failing overlay is logged and the flow still advances: a visible level swap beats a soft-lock behind the cover.
     */
    private async cover() {
        const { flow, overlay, audio } = this.deps;
        try {
            audio.duckMusic();
            await overlay.show(transitionCard(flow.nextLevel(), this.deps.currentDepth()));
        } catch (err) {
            console.error('Transition cover failed; continuing the exit', err);
        }
        flow.coverComplete();
    }

    /** Called after the level swap, while still covered: hold, fade out, unlock (always, even if the overlay fails). */
    private async reveal() {
        const { flow, overlay, audio } = this.deps;
        const T = Config.Transition;
        try {
            try {
                await this.wait(T.holdDuration);
                audio.restoreMusic(); // Music swells back as the next cave fades in
                await overlay.hide(T.fadeOutDuration);
            } catch (err) {
                console.error('Transition reveal failed; unlocking anyway', err);
                audio.restoreMusic(); // Never leave the music ducked (a second call after a successful one just re-fades to full)
            }
            this.deps.onRevealed();
        } finally {
            flow.revealComplete(); // Always unlock, whatever threw above (the error still surfaces)
        }
    }

    private wait(seconds: number): Promise<void> {
        return new Promise(resolve => { gsap.delayedCall(seconds, resolve); });
    }
}
