import type * as PIXI from 'pixi.js';
import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import type { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import { MapRevealLayer } from '../lidar/MapRevealLayer.ts';
import { Emitter, type Unsubscribe } from './Emitter.ts';
import type { GameFlow, SentryProgress } from './GameFlow.ts';

/**
 * The Sentry-collection reward of one cave: counts first-time pickups through `GameFlow` (so nothing counts
 * during a transition or behind the menu), feeds the HUD pips via `onProgress`, and on completion plays the
 * glowy-borders-only map reveal (`MapRevealLayer`). Per cave, never persisted.
 */
export class SentryReward {
    private readonly revealLayer: MapRevealLayer;
    private readonly progressChanged = new Emitter<SentryProgress>();

    constructor(
        private readonly flow: GameFlow,
        mapRevealContainer: PIXI.Container,
        private readonly audio: AudioManager,
    ) {
        this.revealLayer = new MapRevealLayer(mapRevealContainer);
    }

    /** New cave (`session` step): target = configured value clamped to the Sentries that spawned. */
    beginCave(configuredTarget: number, spawned: number): void {
        this.flow.beginCave(Math.min(configuredTarget, spawned));
        this.progressChanged.emit(this.flow.sentryProgress());
    }

    /** Level teardown (`session` step detach). */
    endCave(): void {
        this.flow.endCave();
    }

    /** A first-time Sentry pickup (from `CollisionDispatcher`). The last one of the target reveals the map. */
    onPickup(level: Level | null, player: Player | null): void {
        // Same guards as exit contacts: nothing counts while a transition is pending/running
        const result = this.flow.recordSentryPickup();
        if (result === 'ignored') return;

        this.progressChanged.emit(this.flow.sentryProgress());

        if (result === 'completed') this.revealMap(level, player);
    }

    /** `levelEffects` detach: clears the reveal (kills its timeline). */
    clearReveal(): void {
        this.revealLayer.clear();
    }

    progress(): SentryProgress {
        return this.flow.sentryProgress();
    }

    /** Fires on every counted pickup and on every new cave. */
    onProgress(cb: (progress: SentryProgress) => void): Unsubscribe {
        return this.progressChanged.on(cb);
    }

    private revealMap(level: Level | null, player: Player | null): void {
        if (!level || !player?.body) return;
        const pos = player.body.getPosition();
        const ppm = Config.PixelsPerMeter;
        this.revealLayer.reveal(level.getContourLoops(), { x: pos.x * ppm, y: pos.y * ppm });
        this.audio.playSfx('mapReveal');
    }
}
