import * as PIXI from 'pixi.js';
import { ParticleEffectsConfig } from '../config/ParticleEffectsConfig';
import { ParticleEffect, ParticleEffectOptions } from '../particles/ParticleEffect';
import { CurvePanel } from './CurvePanel';

/**
 * The previewer's scene: one effect at a time, picked and edited in the `CurvePanel` (#188). It follows the pointer;
 * a click replays it (bursts emit once per play).
 */
export class EffectsWorld {
    private readonly container: PIXI.Container;
    private effect: ParticleEffect | null = null;
    private readonly pointer = { x: 0, y: 0 };

    constructor(app: PIXI.Application) {
        this.container = new PIXI.Container();
        app.stage.addChild(this.container);
        this.pointer.x = window.innerWidth / 2;
        this.pointer.y = window.innerHeight / 2;

        app.canvas.addEventListener('pointermove', e => {
            this.pointer.x = e.offsetX;
            this.pointer.y = e.offsetY;
        });
        app.canvas.addEventListener('pointerdown', () => this.replay());

        const initial = new URLSearchParams(location.search).get('effect') ?? 'SentryTrail';
        new CurvePanel(ParticleEffectsConfig, initial in ParticleEffectsConfig ? initial : 'SentryTrail', (_name, options) => this.show(options));
    }

    private show(options: ParticleEffectOptions): void {
        this.effect?.destroy();
        this.effect = new ParticleEffect(options);
        this.container.addChild(this.effect.container);
        this.replay();
    }

    private replay(): void {
        if (!this.effect) return;
        this.effect.setPosition(this.pointer.x, this.pointer.y);
        if (this.effect.isPlaying()) this.effect.stop();
        this.effect.play();
    }

    update(deltaTime: number) {
        if (!this.effect) return;
        this.effect.setPosition(this.pointer.x, this.pointer.y);
        this.effect.update(deltaTime);
    }

    onResize(_width: number, _height: number) {}
}
