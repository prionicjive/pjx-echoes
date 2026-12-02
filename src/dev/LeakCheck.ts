import gsap from 'gsap';
import type * as PIXI from 'pixi.js';
import { LeakSample, findDriftingMetrics, formatLeakLine } from './leakStats';

/**
 * Dev-only leak probe (open the dev server with `?leakcheck`). World samples it between level detach and
 * attach, when nothing level-owned should exist, and logs one line per reset:
 *
 *   [leak] reset #7  tweens=4 orphans=0 | textures=12 gfxCtx=9 spriteCache=3 | lights=0 effects=0 pooled=14
 *
 * - tweens: every live GSAP tween/timeline (nested included). Persistent HUD/audio/overlay tweens make this a
 *   small constant, not zero; it must stay flat across resets.
 * - orphans: tweens whose target is a destroyed PIXI object. Must always be 0.
 * - textures: GPU-managed texture sources. gfxCtx / spriteCache: PIXI's per-Graphics-context and per-sprite
 *   GPU caches (private fields, `n/a` if PIXI renames them); entries for objects that were never destroyed
 *   pile up here.
 * - lights / effects: LightManager / ParticleEffectManager registries (0 between levels). pooled: pooled
 *   burst effects, which grow to their caps by design and are ignored by the drift warning. Their particle
 *   sprites live in spriteCache, so spriteCache is not judged while pooled is still rising (warm-up).
 *
 * After 5 resets a warning names any metric that rose at every one of the last 5 samples.
 * `window.__echoesLeak()` logs a snapshot on demand. World only constructs this behind
 * `import.meta.env.DEV`, so production builds drop the module entirely.
 */
export class LeakCheck {
    private static readonly DRIFT_WINDOW = 5;
    private samples: LeakSample[] = [];
    private resets = 0;

    /** True when the page was opened with `?leakcheck` (callers must also gate on import.meta.env.DEV). */
    static isRequested(): boolean {
        try {
            return new URLSearchParams(window.location.search).has('leakcheck');
        } catch {
            return false;
        }
    }

    constructor(
        private readonly renderer: PIXI.Renderer,
        private readonly getCounts: () => { lights: number; effects: number; pooled: number },
    ) {
        (window as unknown as { __echoesLeak?: () => void }).__echoesLeak = () => this.log('manual');
        console.info('[leak] dev leak check on: one line per level reset (window.__echoesLeak() for a snapshot)');
    }

    /** Call between level detach and attach. */
    sampleReset(): void {
        this.resets++;
        const sample = this.log(`reset #${this.resets}`);
        this.samples.push(sample);
        if (this.samples.length > 50) this.samples.shift();

        // Pooled bursts grow to their caps by design, and each one keeps its particle sprites in PIXI's
        // sprite cache, so spriteCache is only judged once pooled has levelled off.
        const drifting = findDriftingMetrics(this.samples, LeakCheck.DRIFT_WINDOW, ['pooled'], { spriteCache: 'pooled' });
        if (drifting.length > 0) {
            console.warn(`[leak] rising across the last ${LeakCheck.DRIFT_WINDOW} resets: ${drifting.join(', ')}`);
        }
    }

    private log(label: string): LeakSample {
        const gsapStats = this.gsapStats();
        const pixiStats = this.pixiStats();
        const counts = this.getCounts();
        const line = formatLeakLine(label, [gsapStats, pixiStats, counts]);
        if (gsapStats.orphans) console.warn(line);
        else console.log(line);
        return { ...gsapStats, ...pixiStats, ...counts };
    }

    private gsapStats(): LeakSample {
        const children = gsap.globalTimeline.getChildren(true, true, true);
        let orphans = 0;
        for (const child of children) {
            if (!(child instanceof gsap.core.Tween)) continue;
            const targets = child.targets() as { destroyed?: unknown }[];
            if (targets.some(t => t !== null && typeof t === 'object' && t.destroyed === true)) orphans++;
        }
        return { tweens: children.length, orphans };
    }

    private pixiStats(): LeakSample {
        // Private PIXI 8 fields: read defensively, report null when missing
        const r = this.renderer as unknown as {
            texture?: { managedTextures?: unknown[] };
            graphicsContext?: { _gpuContextHash?: Record<string, unknown> };
            renderPipes?: { sprite?: { _gpuSpriteHash?: Record<string, unknown> } };
        };
        const countLive = (hash: Record<string, unknown> | undefined) =>
            hash ? Object.values(hash).filter(Boolean).length : null;
        return {
            textures: r.texture?.managedTextures?.length ?? null,
            gfxCtx: countLive(r.graphicsContext?._gpuContextHash),
            spriteCache: countLive(r.renderPipes?.sprite?._gpuSpriteHash),
        };
    }
}
