// Pure (no PIXI / Planck / DOM): the timing of one LIDAR pulse. The wavefront grows at `expansionSpeed` up to
// `maxRadius`, activates scan stretches as it passes their trigger radius, then fades. `LidarPulse` owns one and
// only adds the scan and the arc rendering.
import { LidarConfig } from '../config/LidarConfig';

export type LidarPhase = 'expanding' | 'fading' | 'dead';

export interface WavefrontTiming {
    expansionSpeed: number;
    maxRadius: number;
    fadeOutDuration: number;
}

export class LidarWavefront<T extends { readonly triggerRadius: number }> {
    radius = 0;
    phase: LidarPhase = 'expanding';
    fadeAlpha = 1;

    /** [0, activated) are active, [drained, activated) not yet handed out. */
    private activated = 0;
    private drained = 0;

    /** `items` must be sorted by `triggerRadius`. */
    constructor(
        private readonly items: readonly T[],
        private readonly timing: WavefrontTiming = LidarConfig,
    ) {}

    update(dt: number): void {
        if (this.phase === 'dead') return;
        const { expansionSpeed, maxRadius, fadeOutDuration } = this.timing;

        if (this.phase === 'expanding') {
            this.radius += expansionSpeed * dt;
            if (this.radius >= maxRadius) {
                this.radius = maxRadius;
                this.phase = 'fading';
                // The scan only produces stretches within reach, but a trigger computed by `Math.hypot` on a point
                // clipped to `maxRadius` can land an ulp above it: when the wave is done, everything is due.
                this.activated = this.items.length;
            } else {
                while (this.activated < this.items.length && this.items[this.activated].triggerRadius <= this.radius) {
                    this.activated++;
                }
            }
        }

        if (this.phase === 'fading') {
            if (fadeOutDuration <= 0) {
                this.fadeAlpha = 0;
                this.phase = 'dead';
            } else {
                this.fadeAlpha -= dt / fadeOutDuration;
                if (this.fadeAlpha <= 0) {
                    this.fadeAlpha = 0;
                    this.phase = 'dead';
                }
            }
        }
    }

    /** Appends the items activated since the last drain to `out` (caller-owned). */
    drain(out: T[]): void {
        while (this.drained < this.activated) out.push(this.items[this.drained++]);
    }

    isDead(): boolean {
        return this.phase === 'dead';
    }
}
