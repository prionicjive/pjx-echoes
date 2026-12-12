import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { DEFAULT_PULSE_STYLE, LidarConfig, type LidarPulseStyle } from '../config/LidarConfig';
import type { PulseRingStyle } from '../config/StalkerConfig';
import { Point } from '../utils/types';
import { edgesInCircle, revealStretches } from './EdgeReveal';
import { EdgeGlowSegment } from './EdgeGlowSegment';
import { GlowChunkPacker } from './GlowChunkPacker';
import { GlowMesh } from './GlowMesh';
import { LidarCoverage } from './LidarCoverage';
import { LidarPulse } from './LidarPulse';
import { stretchRanges, traceGlow, traceGradientGlow, type RevealGradient, type ScanStretch } from './LidarScan';
import type { LidarSurface } from './LidarSurface';
import { LidarWavefront } from './LidarWavefront';
import type { PulseFront } from './PulseFront';
import { PulseRings } from './PulseRings';

/** A local reveal in progress (a Stalker's death): its own wavefront over the stretches within its radius. */
interface AreaReveal {
    readonly wave: LidarWavefront<ScanStretch>;
    readonly cx: number;
    readonly cy: number;
    readonly radius: number;
    readonly gradient: Readonly<RevealGradient>;
}

export class LidarManager {
    private activePulse: LidarPulse | null = null;
    private cooldownTimer: number = 0;

    // Edge glows come in two modes, chosen by LidarConfig.glowDuration:
    //  - Retained (0 = glows never expire, the shipped setting): each revealed stretch of wall is claimed in
    //    `coverage` and only its not-yet-covered parts are drawn, ONCE, and kept. So the first pulse to reveal a
    //    stretch keeps its colour, and the glow count is bounded by the cave's walls. Drawn as quads appended to one
    //    mesh (`GlowMesh`, #152), or, behind the `?debug` Glow A/B button (`lidarGlowStrokes`), stroked into chunked
    //    Graphics (`GlowChunkPacker`, the path before #152). The choice is made per level (`useSurface`).
    //  - Timed (> 0): glows fade, so every stretch becomes its own glow (no coverage) and `activeGlows` is
    //    re-stroked into one shared Graphics each frame.
    private activeGlows: EdgeGlowSegment[] = [];
    private readonly edgeGlowGraphics: PIXI.Graphics = new PIXI.Graphics();

    private readonly glowLayer = new PIXI.Container();
    private readonly glowChunks: PIXI.Graphics[] = [];
    private readonly packer = new GlowChunkPacker(LidarConfig.glowChunkSegments);
    private readonly glowMesh = new GlowMesh();
    /** This level's retained glows go to the stroked chunks instead of the mesh (`?debug` A/B, read per level). */
    private strokeRetained = false;
    /** Stroked sub-segments (one stroke each, the unit `glowChunkSegments` and the `?debug` baselines count). */
    private retainedSegments = 0;
    private retainedPoints = 0;
    /** The current level's walls, and what this level's pulses have revealed of them (retained mode). */
    private surface: LidarSurface | null = null;
    private coverage: LidarCoverage | null = null;
    /** Reused per frame: stretches the pulse activated this frame, and [from, to] pairs to draw. */
    private readonly stretchScratch: ScanStretch[] = [];
    private readonly rangeScratch: number[] = [];

    /** Pulse ids never reset, so they stay unique across levels (`PulseFrontTracker` compares them). */
    private pulseSerial = 0;
    /** Reused for every `onPulseFront` call. */
    private readonly front = { id: 0, originX: 0, originY: 0, radius: 0 };
    /** Area reveals in progress, each timed by its own wavefront (several may run at once). */
    private readonly reveals: AreaReveal[] = [];
    private readonly revealRanges: number[] = [];
    private readonly queryScratch: number[] = [];
    /** Hit / death rings on the LIDAR layer. */
    private readonly rings = new PulseRings();

    /** Called only when a pulse actually starts (not on cooldown / active-pulse no-ops). */
    onFired: (() => void) | null = null;

    /**
     * Called once per frame while the current pulse's front expands, including the frame it reaches its max radius
     * and dies (so this runs per frame here, not per physics step: a 144 Hz frame may run no step). The front object
     * is reused: read it, never keep it. The listener may call `revealArea` and `ring`.
     */
    onPulseFront: ((front: PulseFront) => void) | null = null;

    /**
     * @param useStrokes `?debug` A/B: retained glows as stroked chunks (the pre-#152 path), read at each new level.
     * @param defaultStyle the everyday pulse look (`?debug&lidar=` swaps its palette): used when `fire` names none,
     *   and by area reveals' glows.
     */
    constructor(
        private readonly useStrokes: () => boolean = () => false,
        private readonly defaultStyle: LidarPulseStyle = DEFAULT_PULSE_STYLE,
    ) {
        this.edgeGlowGraphics.blendMode = 'add';
    }

    /**
     * Attempt to fire a new LIDAR pulse from the given origin.
     * No-ops if a pulse is already active or cooldown hasn't elapsed. `style` is only its look (the Ascendant sonar,
     * #207): the scan, reveal, coverage and Stalker hits are the same for every pulse.
     */
    fire(origin: Point, surface: LidarSurface, style: LidarPulseStyle = this.defaultStyle): void {
        if (this.activePulse && !this.activePulse.isDead()) return;
        if (this.cooldownTimer > 0) return;

        // Clean up previous dead pulse
        if (this.activePulse) {
            this.activePulse.destroy();
            this.activePulse = null;
        }

        this.useSurface(surface);
        this.activePulse = new LidarPulse(origin, surface, style);
        this.front.id = ++this.pulseSerial;
        this.cooldownTimer = LidarConfig.cooldown;
        this.onFired?.();
    }

    /**
     * Maps every wall within `radius` of (cx, cy), through rock, as a ring growing from there at `speed` m/s (a
     * Stalker's death reveal, or the whole cave once every Stalker is dead). It claims coverage like a pulse, so only
     * wall not revealed yet glows, coloured and faded by `gradient` from the centre out to `radius`.
     */
    revealArea(surface: LidarSurface, cx: number, cy: number, radius: number, speed: number, gradient: Readonly<RevealGradient>): void {
        this.useSurface(surface);
        const ranges = this.revealRanges;
        ranges.length = 0;
        const count = edgesInCircle(surface, cx, cy, radius, ranges, this.queryScratch);
        const stretches = revealStretches(surface, ranges, count, cx, cy, LidarConfig.maxRadialSpan);
        ranges.length = 0;
        if (stretches.length === 0) return;
        const wave = new LidarWavefront(stretches, { expansionSpeed: speed, maxRadius: radius, fadeOutDuration: 0 });
        this.reveals.push({ wave, cx, cy, radius, gradient });
    }

    /** A short fading ring at (x, y), meters, on the LIDAR layer (visible in masked play). */
    ring(x: number, y: number, style: PulseRingStyle, color: number): void {
        this.rings.add(x, y, style, color);
    }

    /** Makes `surface` the current walls: another level's glows, reveals and coverage never outlive their level. */
    private useSurface(surface: LidarSurface): void {
        if (surface === this.surface) return;
        // reset() normally did this already
        this.activeGlows = [];
        this.edgeGlowGraphics.clear();
        this.clearRetainedGlows();
        this.reveals.length = 0;
        this.surface = surface;
        this.coverage = new LidarCoverage(surface.loopLength);
        this.strokeRetained = this.useStrokes();
        // The mesh stays a child of the glow layer (never re-added), hidden while the strokes are in use
        if (!this.strokeRetained && this.glowMesh.mesh.parent !== this.glowLayer) this.glowLayer.addChildAt(this.glowMesh.mesh, 0);
    }

    update(dt: number): void {
        // Tick cooldown
        if (this.cooldownTimer > 0) {
            this.cooldownTimer -= dt;
            if (this.cooldownTimer < 0) this.cooldownTimer = 0;
        }

        // Update active pulse and turn newly activated stretches into glows
        const pulse = this.activePulse;
        if (pulse) {
            const wasExpanding = pulse.isExpanding();
            pulse.update(dt);

            const fresh = this.stretchScratch;
            pulse.drainNewStretches(fresh);
            if (fresh.length > 0) this.addGlows(pulse.originX, pulse.originY, fresh, null, pulse.style);
            fresh.length = 0;

            if (wasExpanding && this.onPulseFront) {
                const front = this.front;
                front.originX = pulse.originX;
                front.originY = pulse.originY;
                front.radius = pulse.radius;
                this.onPulseFront(front);
            }

            if (pulse.isDead()) {
                pulse.destroy();
                this.activePulse = null;
            }
        }

        // Area reveals, by index: the pulse-front listener above may just have added one
        if (this.reveals.length > 0) {
            const fresh = this.stretchScratch;
            for (let i = 0; i < this.reveals.length; i++) {
                const reveal = this.reveals[i];
                reveal.wave.update(dt);
                reveal.wave.drain(fresh);
                if (fresh.length > 0) this.addGlows(reveal.cx, reveal.cy, fresh, reveal, this.defaultStyle);
                fresh.length = 0;
            }
            let kept = 0;
            for (const reveal of this.reveals) if (!reveal.wave.isDead()) this.reveals[kept++] = reveal;
            this.reveals.length = kept;
        }
        this.rings.update(dt);

        // Age timed glows and remove expired ones (retained glows never change, so there is nothing to age)
        if (this.activeGlows.length > 0) {
            for (const glow of this.activeGlows) {
                glow.update(dt);
            }
            this.activeGlows = this.activeGlows.filter(g => !g.isExpired());
        }
    }

    private isRetained(): boolean {
        return LidarConfig.glowDuration <= 0;
    }

    /**
     * Retained: claims each stretch in the coverage and draws only the parts that were not covered yet.
     * Timed: every stretch (split where it wraps past its loop's start) becomes a fading glow.
     * Coloured by distance from (ox, oy) on the LIDAR gradient, or (area reveals) on the reveal's own gradient.
     */
    private addGlows(ox: number, oy: number, stretches: readonly ScanStretch[], reveal: AreaReveal | null, style: LidarPulseStyle): void {
        const surface = this.surface!;
        const ranges = this.rangeScratch;
        const retained = this.isRetained();
        for (const st of stretches) {
            ranges.length = 0;
            const count = retained ? this.coverage!.claim(st.loop, st.from, st.length, ranges) : stretchRanges(surface, st, ranges);
            for (let r = 0; r < count; r++) {
                const from = ranges[r * 2], to = ranges[r * 2 + 1];
                const glow = new EdgeGlowSegment(reveal === null
                    ? traceGlow(surface, st.loop, from, to, ox, oy, LidarConfig.maxRadius, style.gradient)
                    : traceGradientGlow(surface, st.loop, from, to, ox, oy, reveal.radius, reveal.gradient));
                if (retained) this.retainGlow(glow); else this.activeGlows.push(glow);
            }
        }
        ranges.length = 0;
    }

    /** Appends a new glow to the mesh, or (`?debug` strokes) strokes it once into the open chunk. */
    private retainGlow(glow: EdgeGlowSegment): void {
        const subSegments = glow.points.length - 1;
        if (subSegments < 1) return;
        if (!this.strokeRetained) {
            this.glowMesh.add(glow.points, Config.PixelsPerMeter, LidarConfig.glowThickness, glow.getAlpha());
            this.retainedSegments += subSegments;
            this.retainedPoints += glow.points.length;
            return;
        }
        const { chunk, opened } = this.packer.place(subSegments);
        if (opened) {
            const gfx = new PIXI.Graphics();
            gfx.blendMode = 'add';
            this.glowChunks.push(gfx);
            this.glowLayer.addChild(gfx);
        }
        glow.render(this.glowChunks[chunk], Config.PixelsPerMeter);
        this.retainedSegments += subSegments;
        this.retainedPoints += glow.points.length;
    }

    /**
     * Keeps `container`'s children attached across frames: any add / remove on the stage makes PIXI rebuild its whole
     * instruction set. The glow layer is (re)attached only after a level teardown emptied the container, and a pulse's
     * arc only when the pulse starts (under the glows); a dead pulse's `destroy()` takes its arc off again.
     */
    render(container: PIXI.Container): void {
        const glows = this.isRetained() ? this.glowLayer : this.edgeGlowGraphics;
        if (glows.parent !== container) container.addChild(glows);
        this.rings.render(container);

        // Wavefront arc, redrawn in place
        const pulse = this.activePulse;
        if (pulse && !pulse.isDead()) {
            if (pulse.arc.parent !== container) container.addChildAt(pulse.arc, 0);
            pulse.renderArc();
        }

        // Persistent edge glows: retained ones are static (the mesh uploads only on a frame that added quads), timed
        // ones are re-stroked
        if (this.isRetained()) {
            this.glowMesh.flush();
            return;
        }
        this.edgeGlowGraphics.clear();
        const ppm = Config.PixelsPerMeter;

        for (const glow of this.activeGlows) {
            glow.render(this.edgeGlowGraphics, ppm);
        }
    }

    /** Edge-glow sub-segments (one stroke each) and their points, retained and timed (`?debug` overlay). */
    getDebugCounts(): { glowSegments: number; glowPoints: number } {
        let glowSegments = this.retainedSegments;
        let glowPoints = this.retainedPoints;
        for (const glow of this.activeGlows) {
            glowSegments += glow.points.length - 1;
            glowPoints += glow.points.length;
        }
        return { glowSegments, glowPoints };
    }

    /** Clears all active state between levels. Does not destroy the Graphics object. */
    reset(): void {
        if (this.activePulse) {
            this.activePulse.destroy();
            this.activePulse = null;
        }
        this.activeGlows = [];
        this.edgeGlowGraphics.clear();
        this.clearRetainedGlows();
        this.reveals.length = 0;
        this.rings.reset();
        this.surface = null;
        this.coverage = null;
        this.cooldownTimer = 0;
    }

    /** Destroys every retained chunk (a Graphics that was only removed from its parent would keep its GPU geometry). */
    private clearRetainedGlows(): void {
        for (const gfx of this.glowChunks) {
            this.glowLayer.removeChild(gfx);
            gfx.destroy();
        }
        this.glowMesh.clear();
        this.glowChunks.length = 0;
        this.packer.reset();
        this.retainedSegments = 0;
        this.retainedPoints = 0;
    }

    /** Full teardown — only call when the manager itself will no longer be used. */
    destroy(): void {
        this.reset();
        this.edgeGlowGraphics.destroy();
        this.glowMesh.destroy();
        this.glowLayer.destroy();
        this.rings.destroy();
    }
}
