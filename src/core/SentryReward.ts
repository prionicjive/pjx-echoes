import type * as PIXI from 'pixi.js';
import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import type { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import { sentryPickupRate } from '../audio/PickupPitch.ts';
import { MapRevealLayer } from '../lidar/MapRevealLayer.ts';
import type { GameFlow } from './GameFlow.ts';

/**
 * The Sentry-collection reward of one cave: counts first-time pickups through `GameFlow` (so nothing counts
 * during a transition or behind the menu), plays each pickup a pentatonic step higher (no HUD pips, #136), and on completion plays the
 * glowy-borders-only map reveal (`MapRevealLayer`). Per cave, never persisted.
 */
export class SentryReward {
    private readonly revealLayer: MapRevealLayer;

    constructor(
        private readonly flow: GameFlow,
        mapRevealContainer: PIXI.Container,
        private readonly audio: AudioManager,
    ) {
        this.revealLayer = new MapRevealLayer(mapRevealContainer);
    }

    /** New cave (`session` step): the reveal needs every Sentry that spawned (#136); `revealsMap` false = no reveal. */
    beginCave(revealsMap: boolean, spawned: number): void {
        this.flow.beginCave(revealsMap ? spawned : 0);
    }

    /** Level teardown (`session` step detach). */
    endCave(): void {
        this.flow.endCave();
    }

    /**
     * A first-time Sentry pickup (from `CollisionDispatcher`): plays its sound one pentatonic step higher per counted
     * pickup (#136); the last one of the target reveals the map.
     */
    onPickup(level: Level | null, player: Player | null): void {
        // Same guards as exit contacts: nothing counts while a transition is pending/running
        const result = this.flow.recordSentryPickup();
        const { collected, target } = this.flow.sentryProgress();
        this.audio.playSfx('sentry', result === 'ignored' ? 1 : sentryPickupRate(collected, target, Config.Audio.sentryPitch));
        if (result === 'completed') this.revealMap(level, player);
    }

    /** `levelEffects` detach: clears the reveal (kills its timeline). */
    clearReveal(): void {
        this.revealLayer.clear();
    }

    private revealMap(level: Level | null, player: Player | null): void {
        if (!level || !player?.body) return;
        const pos = player.body.getPosition();
        const ppm = Config.PixelsPerMeter;
        this.revealLayer.reveal(level.getContourLoops(), { x: pos.x * ppm, y: pos.y * ppm });
        this.audio.playSfx('mapReveal');
    }
}
