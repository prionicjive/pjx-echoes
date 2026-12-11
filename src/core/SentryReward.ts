import type { AudioManager } from '../audio/AudioManager.ts';
import { Config } from '../config/Config.ts';
import type { Player } from '../entities/Player.ts';
import type { Level } from '../level/Level.ts';
import { sentryPickupRate } from '../audio/PickupPitch.ts';
import type { MapRevealLayer } from '../lidar/MapRevealLayer.ts';
import type { GameFlow } from './GameFlow.ts';

/**
 * The Sentry-collection reward of one cave: counts first-time pickups through `GameFlow` (so nothing counts
 * during a transition or behind the menu), plays each pickup a pentatonic step higher (no HUD pips, #136), and on completion plays the
 * glowy-borders-only map reveal (`MapRevealLayer`, World's, shared with the last-Stalker clear). Per cave, never persisted.
 */
export class SentryReward {
    constructor(
        private readonly flow: GameFlow,
        /** World's one map-reveal layer, shared with the last-Stalker clear (cleared by World on teardown). */
        private readonly revealLayer: MapRevealLayer,
        private readonly audio: AudioManager,
    ) {}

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

    private revealMap(level: Level | null, player: Player | null): void {
        if (!level || !player?.body) return;
        const pos = player.body.getPosition();
        const ppm = Config.PixelsPerMeter;
        this.revealLayer.reveal(level.getContourLoops(), { x: pos.x * ppm, y: pos.y * ppm });
        this.audio.playSfx('mapReveal');
    }
}
