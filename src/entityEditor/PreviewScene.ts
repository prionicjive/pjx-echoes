// Entity editor (#191): the live preview. One entity built from an edited look with the game's own parts: its
// sprite from the atlas, a real `DynamicLight` drawn through `LightRenderPipeline` into a lightmap (walls cast
// shadows), its `ParticleEffect`, a Planck body from `PhysicsUtils.createBody` bouncing in a small walled room, and
// the game's Bloom + CRT (`PostFx`). A probe ball the player's size can be flung at it to test collisions.
import * as PIXI from 'pixi.js';
import * as planck from 'planck';
import { Config } from '../config/Config';
import type { EntityPreset } from '../config/EntitiesConfig';
import type { ShapeSpec, Vec } from '../config/EntityLook';
import { DynamicLight } from '../light/Light';
import { LightManager } from '../light/LightManager';
import { LightRenderPipeline } from '../core/LightRenderPipeline';
import { PostFx } from '../core/PostFx';
import { SkinManager } from '../core/SkinManager';
import type { ModeSettings } from '../storage/ModeSettings';
import { ParticleEffect } from '../particles/ParticleEffect';
import { ParticleEffectManager } from '../particles/ParticleEffectManager';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import { createLightCollisionData } from '../utils/SpatialGrid';
import type { Segment } from '../utils/types';

const PPM = Config.PixelsPerMeter;
const STEP = 1 / Config.Physics.Step.hz;
/** The room, meters: an outer box and two pillars. */
const ROOM = { width: 22, height: 13 };
const PILLARS: Array<[x: number, y: number, w: number, h: number]> = [[5, 4, 2, 2], [15, 7.5, 1.5, 3]];
const CENTER = { x: ROOM.width / 2, y: ROOM.height / 2 };
const PROBE_RADIUS = 0.48;

export interface PreviewOptions {
    /** Simulate the body (false: hold it still at the room's center, for shape editing). */
    simulate: boolean;
    showShapes: boolean;
    postFx: boolean;
    showLight: boolean;
    showParticles: boolean;
}

/** A point handle for the shape editor: which shape, which point (-1 = the shape's center). */
export interface ShapeHandle { shape: number; point: number }

export class PreviewScene {
    readonly app = new PIXI.Application();
    private root = new PIXI.Container();
    private world = new PIXI.Container();
    private lightLayer = new PIXI.Container();
    private wallsGfx = new PIXI.Graphics();
    private entityLayer = new PIXI.Container();
    private particleLayer = new PIXI.Container();
    private overlayGfx = new PIXI.Graphics();
    private lightmapSprite!: PIXI.Sprite;
    private lightmapTexture!: PIXI.RenderTexture;
    private lightPipeline!: LightRenderPipeline;
    private postFx!: PostFx;
    private tempLightmap = new PIXI.Container();
    private clearRect = new PIXI.Graphics();

    private physics = new planck.World({ gravity: new planck.Vec2(0, 0) });
    private readonly lightCollision = createLightCollisionData(roomSegments());
    private sprite: PIXI.Sprite | null = null;
    private body: planck.Body | null = null;
    private light: DynamicLight | null = null;
    private effect: ParticleEffect | null = null;
    private probe: planck.Body;
    private probeGfx = new PIXI.Graphics();
    private shapes: readonly ShapeSpec[] = [];
    private dynamic = true;

    private zoom = 4;
    private offset = { x: 0, y: 0 }; // world px at the canvas's top-left
    private accumulator = 0;
    /** Zoom onto the entity on the next shape-editing rebuild (set on entering shape editing or picking an entity). */
    refocus = true;
    private drag: { body: planck.Body; target: planck.Vec2 } | null = null;
    private handleDrag: ShapeHandle | null = null;

    options: PreviewOptions = { simulate: true, showShapes: true, postFx: true, showLight: true, showParticles: true };
    /** A shape handle was dragged to a new point (meters, entity-local). */
    onHandleMoved: (handle: ShapeHandle, to: Vec) => void = () => {};

    constructor(private readonly host: HTMLElement) {
        this.probe = PhysicsUtils.createBody(this.physics, {
            type: 'dynamic',
            position: new planck.Vec2(3, ROOM.height - 3),
            linearDamping: 0.35,
            fixture: { density: 1, friction: 0, restitution: 0.3 },
            shapes: [{ shape: 'circle', radius: PROBE_RADIUS }],
        });
        PhysicsUtils.createChainsBodyFromLoops(this.physics, {
            loops: roomLoops().map(loop => ({ vertices: loop.map(([x, y]) => ({ x, y })), pieces: [], signedArea: 0 })),
            edgeFixture: { restitution: Config.Physics.Edge.restitution, friction: 0 },
        });
    }

    async init(): Promise<void> {
        const { clientWidth: w, clientHeight: h } = this.host;
        await this.app.init({ width: w, height: h, backgroundColor: 0x000000 });
        this.host.appendChild(this.app.canvas);

        this.lightmapTexture = PIXI.RenderTexture.create({ width: w, height: h });
        this.lightmapSprite = new PIXI.Sprite(this.lightmapTexture);
        this.clearRect.rect(0, 0, w, h).fill({ color: 0, alpha: 0 });
        const modes = { masked: false } as ModeSettings; // the normal (unmasked) lightmap path
        this.lightPipeline = new LightRenderPipeline(this.app.renderer as PIXI.Renderer, this.tempLightmap, this.lightmapTexture, this.clearRect, modes);

        // Same order as the game: lightmap first, walls above it (they clip the light at the rock), then entities
        this.lightLayer.addChild(this.lightmapSprite);
        this.world.addChild(this.wallsGfx, this.particleLayer, this.entityLayer, this.probeGfx, this.overlayGfx);
        this.root.addChild(this.lightLayer, this.world);
        this.app.stage.addChild(this.root);
        this.postFx = new PostFx(this.root, null);
        this.postFx.applySkin(SkinManager.instance.getActiveSkin());

        this.drawWalls();
        this.fit();
        new ResizeObserver(() => this.resize()).observe(this.host);
        this.bindPointer();
        this.app.ticker.add(t => this.tick(Math.min(t.deltaMS / 1000, 0.1)));
    }

    /** Rebuilds the entity from a preset (keeps its position and motion when it had a body). */
    setEntity(preset: EntityPreset): void {
        const pos = this.body?.getPosition().clone() ?? new planck.Vec2(CENTER.x, CENTER.y);
        const vel = this.body?.getLinearVelocity().clone() ?? new planck.Vec2(2.5, 1.7);
        this.clearEntity();

        const t = PIXI.Texture.from(preset.sprite.texture);
        this.sprite = new PIXI.Sprite(t);
        this.sprite.anchor.set(0.5);
        this.sprite.width = preset.sprite.widthInMeters * PPM;
        this.sprite.height = preset.sprite.heightInMeters * PPM;
        this.sprite.tint = preset.sprite.color;
        this.entityLayer.addChild(this.sprite);

        const body = preset.body!;
        this.dynamic = body.type === 'dynamic';
        this.shapes = body.shapes;
        this.body = PhysicsUtils.createBody(this.physics, {
            ...body,
            type: this.options.simulate ? 'dynamic' : 'static',
            position: pos,
            // Collide with the room and the probe whatever the game's filter is: the preview is about the shape
            fixture: { ...body.fixture, filterCategoryBits: 0x0001, filterMaskBits: 0xffff, isSensor: false },
        });
        if (!this.options.simulate) {
            this.body.setTransform(new planck.Vec2(CENTER.x, CENTER.y), 0);
            if (this.refocus) this.focus(Math.max(preset.sprite.widthInMeters, preset.sprite.heightInMeters, ...body.shapes.map(extentOf)));
            this.refocus = false;
        } else if (this.dynamic) this.body.setLinearVelocity(vel);
        // A static entity (torch, exit, ...) still moves in the preview when flung, but slows down quickly
        if (!this.dynamic) this.body.setLinearDamping(Math.max(body.linearDamping ?? 0, 2));

        if (preset.light && this.options.showLight) {
            this.light = new DynamicLight({ x: pos.x, y: pos.y }, this.lightCollision, { ...preset.light });
            this.light.cullExempt = true;
            LightManager.instance.addLight(this.light);
        }
        if (preset.particleEffect && this.options.showParticles) {
            this.effect = new ParticleEffect({ ...preset.particleEffect });
            this.particleLayer.addChild(this.effect.container);
            ParticleEffectManager.instance.addEffect(this.effect);
            this.effect.setPosition(pos.x * PPM, pos.y * PPM);
            this.effect.play();
        }
    }

    /** Throws the entity in a random direction (and wakes it). */
    kick(): void {
        if (!this.body || !this.options.simulate) return;
        const a = Math.random() * Math.PI * 2;
        this.body.setLinearVelocity(new planck.Vec2(Math.cos(a) * 6, Math.sin(a) * 6));
        this.body.setAngularVelocity((Math.random() - 0.5) * 4);
    }

    /** Sends the probe ball at the entity. */
    fireProbe(): void {
        if (!this.body) return;
        const from = this.probe.getPosition(), to = this.body.getPosition();
        const d = planck.Vec2.sub(to, from);
        const len = Math.hypot(d.x, d.y) || 1;
        this.probe.setLinearVelocity(new planck.Vec2(d.x / len * 9, d.y / len * 9));
    }

    applyPostFx(): void {
        if (this.options.postFx) this.postFx.applySkin(SkinManager.instance.getActiveSkin());
        else this.root.filters = [];
    }

    private clearEntity(): void {
        if (this.sprite) { this.sprite.destroy(); this.sprite = null; }
        if (this.body) { this.physics.destroyBody(this.body); this.body = null; }
        if (this.light) { LightManager.instance.removeLight(this.light); this.light = null; }
        if (this.effect) { ParticleEffectManager.instance.removeEffect(this.effect); this.effect = null; }
    }

    private tick(dt: number): void {
        this.accumulator += dt;
        let steps = 0;
        while (this.accumulator >= STEP && steps++ < 5) {
            this.accumulator -= STEP;
            if (this.drag) {
                const p = this.drag.body.getPosition();
                this.drag.body.setLinearVelocity(new planck.Vec2((this.drag.target.x - p.x) * 15, (this.drag.target.y - p.y) * 15));
            }
            this.physics.step(STEP);
        }
        if (steps > 5) this.accumulator = 0;

        const ppm = PPM;
        if (this.body && this.sprite) {
            const p = this.body.getPosition();
            this.sprite.position.set(p.x * ppm, p.y * ppm);
            this.sprite.rotation = this.body.getAngle();
            this.light?.setPosition({ x: p.x, y: p.y });
            this.effect?.setPosition(p.x * ppm, p.y * ppm);
        }
        const q = this.probe.getPosition();
        this.probeGfx.clear().poly(shapeOutline({ shape: 'circle', radius: PROBE_RADIUS }).flatMap(([x, y]) => [(q.x + x) * ppm, (q.y + y) * ppm]), true)
            .fill({ color: 0x32ddff, alpha: 0.85 });

        ParticleEffectManager.instance.update(dt);
        const { width, height } = this.app.renderer;
        this.lightPipeline.updateAndRenderLights(this.offset, width, height, this.zoom);
        this.postFx.reseedNoise();
        this.drawOverlay();
    }

    private drawOverlay(): void {
        const g = this.overlayGfx.clear();
        if (!this.options.showShapes || !this.body) return;
        const touching = hasTouchingContact(this.body);
        const color = touching ? 0xffffff : 0x00ff88;
        const pos = this.body.getPosition(), angle = this.body.getAngle();
        const toPx = ([x, y]: Vec): [number, number] => {
            const c = Math.cos(angle), s = Math.sin(angle);
            return [(pos.x + x * c - y * s) * PPM, (pos.y + x * s + y * c) * PPM];
        };
        const width = 1.5 / this.zoom;
        this.shapes.forEach(spec => {
            const outline = shapeOutline(spec).map(toPx);
            g.poly(outline.flat(), true).stroke({ color, width, alpha: 0.9 });
        });
        if (!this.options.simulate) {
            // Draggable handles: polygon points and every shape's center
            this.shapes.forEach((spec, i) => {
                for (const h of handlesOf(spec)) {
                    const [x, y] = toPx(h.at);
                    const hot = this.handleDrag?.shape === i && this.handleDrag.point === h.point;
                    const size = 8 / this.zoom;
                    g.rect(x - size / 2, y - size / 2, size, size)
                        .fill({ color: hot ? 0xffffff : h.point < 0 ? 0xffcc00 : 0x00ff88 });
                }
            });
        }
    }

    private drawWalls(): void {
        const g = this.wallsGfx.clear();
        // Rock everywhere outside the room, plus the pillars (drawn above the lightmap, like the game's walls)
        const pad = 40;
        g.rect(-pad * PPM, -pad * PPM, (ROOM.width + pad * 2) * PPM, pad * PPM)
            .rect(-pad * PPM, ROOM.height * PPM, (ROOM.width + pad * 2) * PPM, pad * PPM)
            .rect(-pad * PPM, 0, pad * PPM, ROOM.height * PPM)
            .rect(ROOM.width * PPM, 0, pad * PPM, ROOM.height * PPM);
        for (const [x, y, w, h] of PILLARS) g.rect(x * PPM, y * PPM, w * PPM, h * PPM);
        g.fill({ color: 0x07070b });
        g.rect(0, 0, ROOM.width * PPM, ROOM.height * PPM).stroke({ color: 0x1d2030, width: 1 });
        for (const [x, y, w, h] of PILLARS) g.rect(x * PPM, y * PPM, w * PPM, h * PPM).stroke({ color: 0x1d2030, width: 1 });
    }

    /** Whole room in view (physics mode, and on resize). */
    fit(): void {
        const { width, height } = this.app.renderer;
        this.setView(Math.min(width / ((ROOM.width + 1) * PPM), height / ((ROOM.height + 1) * PPM)), CENTER.x * PPM, CENTER.y * PPM);
    }

    /** Shape editing: the room's center (where the entity is held), `size` meters filling half the view. */
    private focus(size: number): void {
        const { width, height } = this.app.renderer;
        this.setView(Math.min(width, height) * 0.5 / (Math.max(size, 0.25) * PPM), CENTER.x * PPM, CENTER.y * PPM);
    }

    /** Zoom and the world px shown at the canvas center. */
    private setView(zoom: number, cx: number, cy: number): void {
        const { width, height } = this.app.renderer;
        this.zoom = Math.min(Math.max(zoom, 0.5), 80);
        this.offset = { x: cx - width / 2 / this.zoom, y: cy - height / 2 / this.zoom };
        this.world.scale.set(this.zoom);
        this.world.position.set(-this.offset.x * this.zoom, -this.offset.y * this.zoom);
    }

    private resize(): void {
        const { clientWidth: w, clientHeight: h } = this.host;
        if (!w || !h) return;
        this.app.renderer.resize(w, h);
        this.lightmapTexture.resize(w, h);
        this.lightmapSprite.width = w;
        this.lightmapSprite.height = h;
        this.clearRect.clear().rect(0, 0, w, h).fill({ color: 0, alpha: 0 });
        this.fit();
    }

    /** Canvas pixel -> world meters. */
    private toWorld(e: PointerEvent): planck.Vec2 {
        const r = this.app.canvas.getBoundingClientRect();
        return new planck.Vec2(
            ((e.clientX - r.left) / this.zoom + this.offset.x) / PPM,
            ((e.clientY - r.top) / this.zoom + this.offset.y) / PPM,
        );
    }

    private bindPointer(): void {
        const canvas = this.app.canvas;
        canvas.addEventListener('pointerdown', e => {
            const p = this.toWorld(e);
            if (!this.options.simulate && this.body) {
                const hit = this.nearestHandle(p);
                if (hit) { this.handleDrag = hit; canvas.setPointerCapture(e.pointerId); }
                return;
            }
            const target = [this.body, this.probe].find(b => b && fixturesOf(b).some(f => f.testPoint(p)));
            if (target) {
                this.drag = { body: target, target: p };
                canvas.setPointerCapture(e.pointerId);
            }
        });
        canvas.addEventListener('pointermove', e => {
            const p = this.toWorld(e);
            if (this.drag) this.drag.target = p;
            if (this.handleDrag && this.body) {
                const c = this.body.getPosition();
                const snap = (v: number) => Math.round(v * 100) / 100;
                this.onHandleMoved(this.handleDrag, [snap(p.x - c.x), snap(p.y - c.y)]);
            }
        });
        // Wheel: zoom about the pointer
        canvas.addEventListener('wheel', e => {
            e.preventDefault();
            const r = canvas.getBoundingClientRect();
            const px = e.clientX - r.left, py = e.clientY - r.top;
            const wx = px / this.zoom + this.offset.x, wy = py / this.zoom + this.offset.y;
            const zoom = Math.min(Math.max(this.zoom * Math.exp(-e.deltaY * 0.0015), 0.5), 80);
            const { width, height } = this.app.renderer;
            this.setView(zoom, wx - px / zoom + width / 2 / zoom, wy - py / zoom + height / 2 / zoom);
        }, { passive: false });
        const end = () => { this.drag = null; this.handleDrag = null; };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
    }

    private nearestHandle(p: planck.Vec2): ShapeHandle | null {
        if (!this.body) return null;
        const c = this.body.getPosition();
        const local: Vec = [p.x - c.x, p.y - c.y];
        let best: ShapeHandle | null = null, bestD = (12 / this.zoom / PPM) ** 2;
        this.shapes.forEach((spec, shape) => {
            for (const h of handlesOf(spec)) {
                const d = (h.at[0] - local[0]) ** 2 + (h.at[1] - local[1]) ** 2;
                if (d < bestD) { bestD = d; best = { shape, point: h.point }; }
            }
        });
        return best;
    }
}

function fixturesOf(body: planck.Body): planck.Fixture[] {
    const out: planck.Fixture[] = [];
    for (let f = body.getFixtureList(); f; f = f.getNext()) out.push(f);
    return out;
}

function hasTouchingContact(body: planck.Body): boolean {
    for (let ce = body.getContactList(); ce; ce = ce.next ?? null) if (ce.contact.isTouching()) return true;
    return false;
}

/** A shape's outline in entity-local meters (circles as 24 chords: never a PIXI arc). */
function shapeOutline(spec: ShapeSpec): Vec[] {
    switch (spec.shape) {
        case 'circle':
            return Array.from({ length: 24 }, (_, i): Vec => {
                const a = (i / 24) * Math.PI * 2;
                return [(spec.x ?? 0) + Math.cos(a) * spec.radius, (spec.y ?? 0) + Math.sin(a) * spec.radius];
            });
        case 'box': {
            const a = ((spec.angle ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
            const hw = spec.width / 2, hh = spec.height / 2;
            return ([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as Vec[])
                .map(([x, y]): Vec => [(spec.x ?? 0) + x * c - y * s, (spec.y ?? 0) + x * s + y * c]);
        }
        case 'polygon':
            return spec.points;
    }
}

/** How far a shape reaches from the entity's center, both ways (meters): its share of the view when editing. */
function extentOf(spec: ShapeSpec): number {
    return 2 * Math.max(...shapeOutline(spec).map(([x, y]) => Math.hypot(x, y)));
}

function handlesOf(spec: ShapeSpec): Array<{ point: number; at: Vec }> {
    if (spec.shape === 'polygon') return spec.points.map((at, point) => ({ point, at }));
    return [{ point: -1, at: [spec.x ?? 0, spec.y ?? 0] }];
}

function roomLoops(): Vec[][] {
    const box = (x: number, y: number, w: number, h: number): Vec[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    return [box(0, 0, ROOM.width, ROOM.height), ...PILLARS.map(([x, y, w, h]) => box(x, y, w, h))];
}

function roomSegments(): Segment[] {
    const segments: Segment[] = [];
    for (const loop of roomLoops()) {
        loop.forEach(([x, y], i) => {
            const [nx, ny] = loop[(i + 1) % loop.length];
            segments.push({ a: { x, y }, b: { x: nx, y: ny } });
        });
    }
    return segments;
}
