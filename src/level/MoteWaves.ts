// Pure (no PIXI / Planck / DOM): the sonar waves running through a cave's motes. Meters and seconds.
import { MotesConfig } from '../config/MotesConfig';

const { waves: WAVES } = MotesConfig;

export type MoteWaveKind = 'lidar' | 'stalkerDeath' | 'ascension';

/** Glowing waves the renderer can show at once (one pulse can kill several Stalkers); the newest win. */
export const MAX_GLOWS = 3;

export interface MoteWave {
    readonly x: number;
    readonly y: number;
    /** Speed given to a mote right at the origin, m/s. */
    readonly push: number;
    /** Speed of the eddies behind the front, m/s. */
    readonly eddy: number;
    /** Seconds the air behind the front blows. */
    readonly blow: number;
    readonly reach: number;
    readonly speed: number;
    readonly glows: boolean;
    age: number;
    /** How hard its air blows now, 1 to 0. */
    force: number;
    /** The front runs from `from` to `to` this frame (equal once it has reached its end). */
    from: number;
    to: number;
}

/** The live waves, each with its own clock. One outlives its front while its air still blows or a mote it lit still glows. */
export class MoteWaves {
    readonly live: MoteWave[] = [];

    /** A wave from (x, y), whose front moves from the next `advance` on. `wildness`: times its eddies. */
    start(kind: MoteWaveKind, x: number, y: number, wildness = 1): void {
        const { push, reach, speed, blow, glows } = WAVES[kind];
        this.live.push({ x, y, push, eddy: WAVES.eddy * wildness, blow, reach, speed, glows, age: 0, force: 1, from: 0, to: 0 });
    }

    advance(dt: number): void {
        const { live } = this;
        for (let i = live.length - 1; i >= 0; i--) {
            const wave = live[i];
            wave.age += dt;
            // Dies away over the last third
            wave.force = Math.min(1, Math.max(0, 3 * (1 - wave.age / wave.blow)));
            wave.from = wave.to;
            wave.to = Math.min(wave.age * wave.speed, wave.reach);
            const over = wave.from >= wave.reach && wave.age > wave.blow && (!wave.glows || wave.age > wave.reach / wave.speed + WAVES.glow.seconds);
            if (over) live.splice(i, 1);
        }
    }

    /** Fills `out` with `[x, y, age]` of the glowing waves, `MAX_GLOWS` at most; an unused slot has age -1. */
    writeGlows(out: Float32Array): void {
        let slot = 0;
        for (let i = this.live.length - 1; i >= 0 && slot < MAX_GLOWS; i--) {
            const wave = this.live[i];
            if (!wave.glows) continue;
            out[slot * 3] = wave.x;
            out[slot * 3 + 1] = wave.y;
            out[slot * 3 + 2] = wave.age;
            slot++;
        }
        for (; slot < MAX_GLOWS; slot++) out[slot * 3 + 2] = -1;
    }
}
