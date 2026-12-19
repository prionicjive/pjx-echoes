/**
 * The player's health (ARCH-7, #155): the canonical light radius in meters, and the Stalker stings taken. Stings,
 * torches, the fade and the snuff change it here; `Player` then drives its light toward `radius` (the light's
 * `options.baseRadius` mirrors it, and its tweens and gutter are only the look). The rules are `LightHealth`'s.
 *
 * Pure: no PIXI, no GSAP.
 */
import { fadeRadius, lightIsOut, stungRadius, type StingRule } from './LightHealth';

export interface PlayerHealthRules extends StingRule {
    /** Meters a torch heals. */
    lightRadiusIncrement: number;
    /** A torch never grows the light past this (meters). */
    maxLightRadius: number;
    /** The light is out at or below this (meters, `lightIsOut`). */
    lightOutRadius: number;
}

export class PlayerHealth {
    private value: number;
    private stings = 0;

    constructor(startRadius: number, private readonly rules: Readonly<PlayerHealthRules>) {
        this.value = startRadius;
    }

    /** Health: the light's target radius, meters. */
    get radius(): number {
        return this.value;
    }

    /** Stalker stings taken since this light was lit (a restart builds a new Player, so a new health). */
    get stingsTaken(): number {
        return this.stings;
    }

    /** True once the light is out (World restarts the cave; a torch no longer relights it). */
    isOut(): boolean {
        return lightIsOut(this.value, this.rules.lightOutRadius);
    }

    /** A torch: +`lightRadiusIncrement` up to `maxLightRadius`. False (and no change) when the light is already out. */
    heal(): boolean {
        if (this.isOut()) return false;
        this.value = Math.min(this.value + this.rules.lightRadiusIncrement, this.rules.maxLightRadius);
        return true;
    }

    /** A Stalker's sting (`stungRadius`): the `stingsToFadeOut`-th puts the light out whatever its size. */
    sting(): void {
        this.stings++;
        this.value = Math.max(stungRadius(this.value, this.stings, this.rules), 0);
    }

    /** The slow fade: `delta` meters, never below 0. Returns true when the radius changed. */
    fade(delta: number): boolean {
        const after = fadeRadius(this.value, delta);
        if (after === this.value) return false;
        this.value = after;
        return true;
    }

    /**
     * Starts the light smaller (a tutorial room's `startLight`, #256): drops health to `radius` when that is below it
     * and above the out radius. Returns true when it changed.
     */
    dimTo(radius: number): boolean {
        if (!(radius < this.value) || lightIsOut(radius, this.rules.lightOutRadius)) return false;
        this.value = radius;
        return true;
    }

    /** World accepted the light-out: health drops to 0, so the light stays out. */
    snuff(): void {
        this.value = 0;
    }
}
