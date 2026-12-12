import * as PIXI from 'pixi.js';
import { Config } from '../config/Config';
import { lerpColor } from '../utils/ColorMath';
import { afterimageAt, collapseAt, flashAt, scorchAt, type FxFrame } from './StalkerFx';

type FxKind = 'afterimage' | 'collapse' | 'flash' | 'hitFlash' | 'scorch';

interface FxItem {
    kind: FxKind;
    sprite: PIXI.Sprite;
    /** The collapse's inhaling halo (collapse only). */
    halo: PIXI.Sprite | null;
    age: number;
    baseScale: number;
    haloBaseScale: number;
    /** The look's tint (collapse: it whitens from here). */
    tint: number;
    /** Collapse only: runs once when it is over (the burst), never after `destroy()`. */
    onDone: (() => void) | null;
}

/** What a Stalker's sprite looks like right now, copied before the entity is destroyed. */
export interface StalkerSilhouette {
    texture: PIXI.Texture;
    /** World px. */
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    tint: number;
}

/**
 * The Stalker's short-lived hit and death visuals that are not particles (#184): the unmasked afterimage of a hit,
 * the death's collapsing husk (whose end lands the burst), the core flash and the floor scorch. Owned by `Level`,
 * stepped in `Level.update` (frame time, so it runs on under the menu like the particles) and destroyed with it:
 * a pending burst never fires after teardown. Curves: the pure `StalkerFx`; tuning: `Config.Stalker.hitFx` / `deathFx`.
 */
export class StalkerFxLayer {
    private readonly items: FxItem[] = [];
    private readonly frame: FxFrame = { alpha: 0, scale: 1 };
    private destroyed = false;

    /**
     * @param fx unmasked, over the entities (afterimage, collapse, flash)
     * @param floor masked, under the entities (the scorch reads only in the light, like the floor it marks)
     */
    constructor(private readonly fx: PIXI.Container, private readonly floor: PIXI.Container) {}

    /** Live effects (`?debug`). */
    get count(): number {
        return this.items.length;
    }

    /** The LIDAR's snapshot of a hit: the silhouette in the halo's red, swelling and fading where it was struck. */
    afterimage(s: Readonly<StalkerSilhouette>): void {
        const a = Config.Stalker.hitFx.afterimage;
        const sprite = this.silhouetteSprite(s, a.color, 'add');
        this.push('afterimage', sprite, null, a.color, null);
    }

    /** The death's anticipation beat: the husk collapses white-hot while its halo inhales, then `onBurst` runs. */
    collapse(s: Readonly<StalkerSilhouette>, onBurst: () => void): void {
        const sprite = this.silhouetteSprite(s, s.tint, 'normal');
        const g = Config.Stalker.glow;
        const halo = this.softSprite(s.x, s.y, g.size * Config.PixelsPerMeter, g.color);
        this.fx.addChildAt(halo, this.fx.getChildIndex(sprite));
        this.push('collapse', sprite, halo, s.tint, onBurst);
    }

    /** The burst's core flash, at world px. */
    flash(x: number, y: number): void {
        const f = Config.Stalker.deathFx.flash;
        this.push('flash', this.softSprite(x, y, f.size * Config.PixelsPerMeter, f.color, this.fx), null, f.color, null);
    }

    /** A hit's core flash, at world px (smaller and quicker than the death's). */
    hitFlash(x: number, y: number): void {
        const f = Config.Stalker.hitFx.flash;
        this.push('hitFlash', this.softSprite(x, y, f.size * Config.PixelsPerMeter, f.color, this.fx), null, f.color, null);
    }

    /** The glow a death leaves on the floor, at world px. */
    scorch(x: number, y: number): void {
        const s = Config.Stalker.deathFx.scorch;
        this.push('scorch', this.softSprite(x, y, s.size * Config.PixelsPerMeter, s.color, this.floor), null, s.color, null);
    }

    update(deltaTime: number): void {
        const dt = deltaTime > 0 && Number.isFinite(deltaTime) ? deltaTime : 0;
        const items = this.items;
        const C = Config.Stalker;
        const f = this.frame;
        for (let i = items.length - 1; i >= 0; i--) {
            const item = items[i];
            item.age += dt;
            let live: boolean;
            switch (item.kind) {
                case 'afterimage': live = afterimageAt(item.age, C.hitFx.afterimage, f); break;
                case 'collapse': live = collapseAt(item.age, C.deathFx, f); break;
                case 'flash': live = flashAt(item.age, C.deathFx.flash, f); break;
                case 'hitFlash': live = flashAt(item.age, C.hitFx.flash, f); break;
                case 'scorch': live = scorchAt(item.age, C.deathFx.scorch, f); break;
            }
            if (!live) {
                items.splice(i, 1);
                this.destroyItem(item);
                const done = item.onDone;
                item.onDone = null;
                done?.();
                if (this.destroyed) return; // the burst's reward may have ended the level
                continue;
            }
            item.sprite.scale.set(item.baseScale * f.scale);
            if (item.kind === 'collapse') {
                // `alpha` is the white-hot mix here; the husk itself stays opaque
                item.sprite.tint = lerpColor(item.tint, 0xffffff, f.alpha);
                const inhale = C.deathFx.inhale;
                const u = Math.min(1, item.age / C.deathFx.collapseSeconds);
                item.halo!.scale.set(item.haloBaseScale * (inhale.from + (inhale.to - inhale.from) * u));
                item.halo!.alpha = 0.5 + 0.5 * f.alpha;
            } else {
                item.sprite.alpha = f.alpha;
            }
        }
    }

    /** Every effect goes, pending bursts included (level teardown). Idempotent. */
    destroy(): void {
        this.destroyed = true;
        for (const item of this.items) {
            item.onDone = null;
            this.destroyItem(item);
        }
        this.items.length = 0;
    }

    private push(kind: FxKind, sprite: PIXI.Sprite, halo: PIXI.Sprite | null, tint: number, onDone: (() => void) | null): void {
        if (this.destroyed) {
            sprite.destroy();
            halo?.destroy();
            return;
        }
        const item: FxItem = {
            kind, sprite, halo, age: 0, baseScale: sprite.scale.x, haloBaseScale: halo?.scale.x ?? 1, tint, onDone,
        };
        this.items.push(item);
        // Drawn at age 0 at once (no one-frame pop at the base size)
        this.update(0);
    }

    private silhouetteSprite(s: Readonly<StalkerSilhouette>, tint: number, blendMode: 'add' | 'normal'): PIXI.Sprite {
        const sprite = new PIXI.Sprite({ texture: s.texture, anchor: 0.5 });
        sprite.width = s.width;
        sprite.height = s.height;
        sprite.position.set(s.x, s.y);
        sprite.rotation = s.rotation;
        sprite.tint = tint;
        sprite.blendMode = blendMode;
        this.fx.addChild(sprite);
        return sprite;
    }

    private softSprite(x: number, y: number, sizePx: number, tint: number, parent?: PIXI.Container): PIXI.Sprite {
        const sprite = new PIXI.Sprite({ texture: PIXI.Texture.from(Config.Spritesheet.Textures.Particles.circleSoft), anchor: 0.5 });
        sprite.width = sprite.height = sizePx;
        sprite.position.set(x, y);
        sprite.tint = tint;
        sprite.blendMode = 'add';
        parent?.addChild(sprite);
        return sprite;
    }

    private destroyItem(item: FxItem): void {
        // The textures are shared spritesheet frames: destroy the sprites, keep the textures
        if (!item.sprite.destroyed) {
            item.sprite.removeFromParent();
            item.sprite.destroy();
        }
        if (item.halo && !item.halo.destroyed) {
            item.halo.removeFromParent();
            item.halo.destroy();
        }
    }
}
