import gsap from 'gsap';
import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import { AphorismDeck, parseAphorisms } from './Aphorisms.ts';
import { restartCard, transitionCard } from './FlowLabels.ts';
import type { GameFlow } from './GameFlow.ts';
import type { TransitionOverlay } from './TransitionOverlay.ts';

export interface TransitionDirectorDeps {
    flow: GameFlow;
    overlay: TransitionOverlay;
    audio: AudioManager;
    /** Depth of the cave an exit leads to (levels completed + 1, for the card). */
    currentDepth(): number;
    /** Depth of the cave being played (`World.getDepth()`): the restart card's. */
    caveDepth(): number;
    /** Rebuild the level the flow now points at (runs while the overlay is fully opaque). */
    swapLevel(): void;
    /** The overlay has faded out on the new level, just before input unlocks (drop buffered input). */
    onRevealed(): void;
}

/**
 * Level transition sequencing on top of `GameFlow` and the DOM `TransitionOverlay`:
 * `exitPending` | `deathPending` → covering (music ducks, or falls silent on a light-out; card fades in) → covered → level swap → revealing (hold,
 * music restores, overlay fades out) → playing. An exit shows the next level's card (a positive aphorism under the depth); a light-out restart shows the
 * death card over the same cave, with its own fade-in and hold (`Config.Transition.death`). GameFlow refuses
 * out-of-phase calls, so overlapping requests are harmless.
 */
export class TransitionDirector {
    /** The light-out card's lines: the built-in fallback until the editable file has loaded. */
    private readonly deathQuotes = new AphorismDeck(Config.Transition.death.fallbackAphorisms);
    /** The exit card's lines (going deeper), likewise. */
    private readonly exitQuotes = new AphorismDeck(Config.Transition.exit.fallbackAphorisms);

    constructor(private readonly deps: TransitionDirectorDeps) {
        void loadAphorisms(Config.Transition.death.aphorismsUrl).then(lines => this.deathQuotes.setLines(lines));
        void loadAphorisms(Config.Transition.exit.aphorismsUrl).then(lines => this.exitQuotes.setLines(lines));
    }

    /**
     * Call once per frame right after the physics steps (an exit contact from inside a step, or the light going out,
     * starts the cover). Returns true when the level was swapped this frame: the old level is gone, so skip the rest.
     */
    afterPhysicsStep(): boolean {
        const { flow } = this.deps;
        if (flow.beginTransition()) void this.cover();

        // Overlay is fully opaque: swap the level out of sight. takeSwap() advances practice first on an exit
        // (next room, or hand off to normal procedural play after the last one); a restart rebuilds the same level.
        if (flow.takeSwap()) {
            this.deps.swapLevel();
            void this.reveal();
            return true;
        }
        return false;
    }

    /**
     * Exit or restart (input already locked by the flow): fade in; the swap happens in afterPhysicsStep() once covered.
     * A failing overlay is logged and the flow still advances: a visible level swap beats a soft-lock behind the cover.
     */
    private async cover() {
        const { flow, overlay, audio } = this.deps;
        try {
            if (flow.transitionKind === 'restart') {
                audio.silenceMusic(); // The light went out: silence, so the `lightOut` sound rings alone
                await overlay.show(restartCard(flow.currentLevel(), this.deps.caveDepth(), this.deathQuotes.next(Math.random)), Config.Transition.death.fadeInDuration);
            } else {
                audio.duckMusic();
                await overlay.show(transitionCard(flow.nextLevel(), this.deps.currentDepth(), this.exitQuotes.next(Math.random)));
            }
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
                await this.wait(flow.transitionKind === 'restart' ? T.death.holdDuration : T.holdDuration);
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

/**
 * The lines of an aphorism file under public/ (`Aphorisms.parseAphorisms`), fetched once. Never rejects: a missing
 * file, a 404 or no network gives no lines, so the deck keeps its fallback (the PWA precaches the file for offline).
 */
async function loadAphorisms(url: string): Promise<string[]> {
    try {
        const response = await fetch(`${import.meta.env.BASE_URL}${url}`);
        // A host that rewrites unknown paths to index.html answers 200 with HTML: that is no aphorism file
        if (!response.ok || /html/i.test(response.headers.get('content-type') ?? '')) return [];
        return parseAphorisms(await response.text());
    } catch {
        return [];
    }
}
