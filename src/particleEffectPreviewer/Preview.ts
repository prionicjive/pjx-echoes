// Preview.ts: the particle editor's live view (#192). Draws one effect with the game's own ParticleEffect, spritesheet
// and (optionally) its Bloom + CRT post-processing, at the game's camera zoom, from a still, orbiting, sweeping or
// pointer-led emitter.

import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { SkinsConfig } from '../config/SkinsConfig';
import { PostFx } from '../core/PostFx';
import { ParticleEffect, type ParticleEffectOptions } from '../particles/ParticleEffect';

export type EmitterMotion = 'still' | 'orbit' | 'sweep' | 'pointer';

export interface PreviewSettings {
    motion: EmitterMotion;
    /** Emitter speed for orbit and sweep, world px/s. */
    moveSpeed: number;
    /** The game's camera zoom (masked play starts at `HardcoreConfig.startZoom`). */
    zoom: number;
    timeScale: number;
    /** Bloom + CRT as in game. */
    gameLook: boolean;
    /** Replays a finished effect (bursts, effects with a duration) after this many seconds; 0 = never. */
    loopEvery: number;
    background: number;
    showEmitter: boolean;
}

let assetsLoaded: Promise<unknown> | null = null;

export class Preview {
    readonly app = new PIXI.Application();
    private readonly world = new PIXI.Container();
    private readonly marker = new PIXI.Graphics();
    private postFx: PostFx | null = null;
    private effect: ParticleEffect | null = null;
    private options: ParticleEffectOptions | null = null;
    private elapsed = 0;
    private sinceEnd = -1;
    private pointer = { x: 0, y: 0 };
    private emitter = { x: 0, y: 0 };
    /** Frames and particles in the last half second, for the stats line. */
    private frames = 0;
    private frameTime = 0;
    fps = 0;

    private constructor(private readonly host: HTMLElement, public settings: PreviewSettings) {}

    static async create(host: HTMLElement, settings: PreviewSettings): Promise<Preview> {
        const p = new Preview(host, settings);
        // DPR 1 on purpose, as in the game (CLAUDE.md Gotchas): no resolution / autoDensity
        await p.app.init({ resizeTo: host, background: settings.background, antialias: false });
        host.appendChild(p.app.canvas);
        assetsLoaded ??= PIXI.Assets.load(Config.Spritesheet.path);
        await assetsLoaded;
        p.app.stage.addChild(p.world);
        p.marker.circle(0, 0, 1.5).fill({ color: 0xffffff, alpha: 0.35 });
        p.marker.moveTo(-6, 0).lineTo(-3, 0).moveTo(3, 0).lineTo(6, 0).moveTo(0, -6).lineTo(0, -3).moveTo(0, 3).lineTo(0, 6)
            .stroke({ color: 0xffffff, alpha: 0.35, width: 1 });
        p.app.canvas.addEventListener('pointermove', e => {
            p.pointer.x = e.offsetX;
            p.pointer.y = e.offsetY;
        });
        p.app.canvas.addEventListener('pointerdown', () => p.replay());
        p.app.ticker.add(t => p.tick(t.deltaMS / 1000));
        p.apply(settings);
        return p;
    }

    apply(settings: PreviewSettings): void {
        this.settings = settings;
        this.app.renderer.background.color = settings.background;
        if (settings.gameLook && !this.postFx) {
            this.postFx = new PostFx(this.world, null);
            this.postFx.applySkin(SkinsConfig.presets[0]);
        } else if (!settings.gameLook && this.postFx) {
            this.world.filters = [];
            this.postFx = null;
        }
        this.marker.visible = settings.showEmitter;
    }

    /** Shows an effect: `rebuild` makes a new one (emitter fields changed), else the live one takes the new look. */
    show(options: ParticleEffectOptions, rebuild: boolean): void {
        this.options = options;
        if (!rebuild && this.effect) {
            this.effect.template = { ...options.particleOptions };
            return;
        }
        if (this.effect) {
            this.world.removeChild(this.effect.container);
            this.effect.destroy();
        }
        this.effect = new ParticleEffect(options);
        this.world.addChild(this.effect.container);
        this.world.addChild(this.marker);
        this.replay();
    }

    replay(): void {
        if (!this.effect) return;
        this.elapsed = 0;
        this.sinceEnd = -1;
        this.placeEmitter();
        this.effect.setPosition(this.emitter.x, this.emitter.y);
        if (this.effect.isPlaying()) this.effect.stop();
        this.effect.play();
    }

    get alive(): number { return this.effect?.aliveParticleCount ?? 0; }
    get capacity(): number { return this.effect?.particleCapacity ?? 0; }

    destroy(): void {
        this.effect?.destroy();
        this.app.destroy(true, { children: true });
    }

    private placeEmitter(): void {
        const s = this.settings;
        const w = this.host.clientWidth, h = this.host.clientHeight;
        const z = s.zoom;
        this.world.scale.set(z);
        this.world.position.set(w / 2, h / 2);
        let x = 0, y = 0;
        const r = Math.min(w, h) / (4 * z);
        const omega = s.moveSpeed / Math.max(1, r);
        switch (s.motion) {
            case 'orbit':
                x = Math.cos(this.elapsed * omega) * r;
                y = Math.sin(this.elapsed * omega) * r;
                break;
            case 'sweep': {
                // Back and forth across the middle: a ping-pong at moveSpeed
                const span = 2 * r * 1.5;
                const d = (this.elapsed * s.moveSpeed) % (2 * span);
                x = (d < span ? d : 2 * span - d) - span / 2;
                break;
            }
            case 'pointer':
                x = (this.pointer.x - w / 2) / z;
                y = (this.pointer.y - h / 2) / z;
                break;
        }
        this.emitter.x = x;
        this.emitter.y = y;
        this.marker.position.set(x, y);
    }

    private tick(realDt: number): void {
        this.frames++;
        this.frameTime += realDt;
        if (this.frameTime >= 0.5) {
            this.fps = Math.round(this.frames / this.frameTime);
            this.frames = 0;
            this.frameTime = 0;
        }
        const dt = Math.min(0.1, realDt) * this.settings.timeScale;
        this.elapsed += dt;
        this.placeEmitter();
        this.postFx?.reseedNoise();
        const fx = this.effect;
        if (!fx) return;
        fx.setPosition(this.emitter.x, this.emitter.y);
        fx.update(dt);
        // A finished effect (burst or duration) replays after loopEvery seconds
        const finished = fx.aliveParticleCount === 0 && (this.options?.burstCount || this.options?.duration !== undefined);
        if (finished && this.settings.loopEvery > 0) {
            if (this.sinceEnd < 0) this.sinceEnd = 0;
            this.sinceEnd += dt;
            if (this.sinceEnd >= this.settings.loopEvery) this.replay();
        }
    }
}
