// Level.ts
/**
 * One playable level: turns a LevelSkeleton (entity positions) and ContourGeometry (cave walls) into the
 * physics chain body, light/LIDAR collision data, rounded wall renderer and every entity, and destroys
 * all of it again. Generation lives in LevelBlueprint / MapUtils and LevelFactory builds Levels, not here.
 *
 * @module Level
 */

import * as PIXI from 'pixi.js';
import * as planck from 'planck';
import { NavGrid } from '../ai/NavGrid';
import { Config } from '../config/Config';
import { EntityType, BodyType } from '../entities/types';
import { BaseEntity, EntityUserData } from '../entities/BaseEntity';
import { Player } from '../entities/Player';
import { Stalker } from '../entities/Stalker';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import type { Point } from '../utils/types';
import type { LevelContext, LevelServices } from './LevelContext';
import { LevelSkeleton } from './LevelSkeleton';
import { Gate } from '../entities/Gate';
import { DebugOverlay, BuildPhase } from '../dev/DebugOverlay';
import { PhysicsManager } from '../physics/PhysicsManager';
import { LidarManager } from '../lidar/LidarManager';
import { buildLidarSurface, type LidarSurface } from '../lidar/LidarSurface';
import { PulseFrontTracker, type PulseFront } from '../lidar/PulseFront';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { GridRayHit, LightCollisionData, SpatialGrid, createLightCollisionData } from '../utils/SpatialGrid';
import { ColorUtils } from '../utils/ColorUtils';
import { RandomGenerator } from '../utils/RandomGenerator';
import type { TileMap } from '../utils/TileKind';
import type { DebugFlags } from '../core/DebugFlags';
import { CaveWallRenderer } from './CaveWallRenderer';
import { EntityRegistry } from './EntityRegistry';
import { spawnListFromSkeleton } from './EntitySpawn';
import { spawnEntity, type SpawnEnv } from './EntityFactories';
import { AscendantConfig } from '../config/AscendantConfig';
import { LidarConfig } from '../config/LidarConfig';
import { MoteField, moteReach } from './MoteField';
import { MoteLayer } from './MoteLayer';
import type { MoteWaveKind } from './MoteWaves';
import { scatterMotes } from './MoteScatter';
import { awayAngleDegrees } from './StalkerFx';
import { StalkerFxLayer } from './StalkerFxLayer';
import { StalkerLooks } from '../config/StalkerLooksConfig';

export interface LevelOptions {
    physicsWorld: planck.World;
    physicsManager: PhysicsManager;
    containers: LevelContainers;
    /** Smooth contour tessellation: drives physics, lights, LIDAR and map reveal. */
    contours: ContourGeometry;
    /** The tile grid the contours came from: the Stalkers' nav grid. */
    map: TileMap;
    entitiesOptions: LevelSkeleton;
    seed: string;
    lidarManager: LidarManager;
    services: LevelServices;
    /** `?debug` flags (read-only): wall rim and contour wireframe visibility. */
    debug: DebugFlags;
    /** `GameFlow.acceptsGameplayEvents()`: enemy AI and the light's fade only run while this is true. */
    isGameplayActive(): boolean;
    /** How fast the player's light fades while playing (meters per second; World picks the tutorial rate in rooms). */
    lightFadePerSecond: number;
    /**
     * The last Stalker of a cave that spawned any just died at (x, y) meters (once per level). World decides the
     * reward (masked play: the Sentry-style map reveal and a wider view).
     */
    onStalkersCleared?(x: number, y: number): void;
}

export interface LevelContainers {
    levelGeometryContainer: PIXI.Container;
    wallsContainer: PIXI.Container;
    /** The motes, over the lightmap and under the rock. */
    motesContainer: PIXI.Container;
    /** The player's trail: outside the entity group, so masked play never masks it. */
    playerTrailContainer: PIXI.Container;
    /** Unmasked effects over the entities (#184: Stalker hits and deaths read outside the player light). */
    fxContainer: PIXI.Container;
    preEntitiesContainer: PIXI.Container;
    entitiesContainer: PIXI.Container;
    postEntitiesContainer: PIXI.Container;
}

/**
 * Creates, updates and destroys everything a level owns: the physics contour body, the wall renderer,
 * the player and every entity. Entities live in one `EntityRegistry` and are spawned from the skeleton's
 * descriptor list through the factory table (`EntityFactories`); exit groups are tied together by `groupId`.
 */
export class Level implements LevelContext {
    private lidarManager: LidarManager;
    readonly services: LevelServices;
    private readonly player: Player;
    private readonly registry = new EntityRegistry<BaseEntity>(entity => entity.body?.getPosition());
    /** Reused by onSwitchPressed (no allocation per press). */
    private readonly groupScratch: BaseEntity[] = [];
    /** Reused by onPulseFront: Stalkers killed this frame. */
    private readonly killScratch: Stalker[] = [];
    /** Walkable tiles for enemy pursuit; closed gates are blocked until their switch is pressed. */
    private readonly nav: NavGrid;
    private readonly gameplayActive: () => boolean;
    private contours: ContourGeometry;
    private lightCollision: LightCollisionData;
    /** The contour loops as the LIDAR walks them (shares `lightCollision`). */
    private lidarSurface: LidarSurface;
    /** `lightCollision.grid`, always built for a level (backs raycastWalls). */
    private readonly wallGrid: SpatialGrid;
    private edgesBody: planck.Body | null = null;
    private wallRenderer: CaveWallRenderer | null = null;
    private contourGraphics: PIXI.Graphics | null = null;
    private dimensions: { width: number; height: number };
    private physicsWorld: planck.World;
    private physicsManager: PhysicsManager;
    private containers: LevelContainers;
    private seed: string;
    private readonly initialSentryCount: number;
    private readonly initialStalkerCount: number;
    private readonly onStalkersCleared?: (x: number, y: number) => void;
    private stalkersClearedFired = false;
    private readonly debug: DebugFlags;
    /** This cave's motes: placed with the cave, or when the `?debug` Motes button first turns them on. */
    private moteField: MoteField | null = null;
    /** Draws `moteField`; made on the first frame, when there is a lightmap to read. */
    private motes: MoteLayer | null = null;
    /** Tells a new LIDAR pulse, which starts a wave through the motes, from the one already running. */
    private readonly moteTracker = new PulseFrontTracker();
    private readonly map: TileMap;
    /** Stalker hit afterimages, death collapses, flashes and scorches (#184). */
    private readonly stalkerFx: StalkerFxLayer;
    /** Kept for the `?debug` Spawn Stalker button (#184 play-tests). */
    private readonly spawnEnv: SpawnEnv;
    private _stalkerHits = 0;

    constructor(
        options: LevelOptions
    ) {
        // Store LevelContext related things
        this.contours = options.contours;
        this.map = options.map;
        this.lightCollision = createLightCollisionData(options.contours.edges);
        if (!this.lightCollision.grid) throw new Error('Level: light collision data has no spatial grid');
        this.wallGrid = this.lightCollision.grid;
        this.lidarSurface = buildLidarSurface(options.contours, this.lightCollision);
        this.physicsWorld = options.physicsWorld;
        this.physicsManager = options.physicsManager;
        this.lidarManager = options.lidarManager;
        this.services = options.services;
        this.debug = options.debug;
        this.gameplayActive = options.isGameplayActive;
        this.onStalkersCleared = options.onStalkersCleared;
        this.nav = new NavGrid(options.map, {
            walls: this.wallGrid,
            clearance: Config.Stalker.nav.clearance,
            cacheSize: Config.Stalker.nav.cacheSize,
        });
        for (const group of options.entitiesOptions.exitGroups) {
            if (group.gatesPositions.length > 0) this.nav.blockGroup(group.id, group.gatesPositions);
        }

        // Store the seed
        this.seed = options.seed;

        // Store the containers
        this.containers = options.containers;

        // Store the dimensions of the level
        this.dimensions = {...options.entitiesOptions.dimensions};

        // Create the edges collision data
        this.edgesBody = this.createLevelEdges(options.physicsWorld);
        DebugOverlay.current?.markBuild(BuildPhase.Physics); // light collision grid + physics chain body

        // Smooth rock fill (and optional rim) built from the same contours as physics and light
        this.wallRenderer = new CaveWallRenderer(this.contours, this.dimensions, this.containers.wallsContainer);

        this.applyDebugGeometryVisibility();

        // Spawn every entity in skeleton order (exit groups, torches, Sentries, Stalkers, player last = on top)
        const env: SpawnEnv = {
            ctx: this,
            containers: this.containers,
            fireLidar: (origin, style) => this.lidarManager.fire(origin, this.lidarSurface, style),
            lightFadePerSecond: options.lightFadePerSecond,
            sentryLook: this.debug.sentryLook,
            stalkerLook: this.debug.stalkerLook,
            stalker: {
                nav: this.nav,
                strategy: () => (this.debug.stalkerAlwaysKnows ? 'alwaysKnows' : 'senses'),
                speedScale: () => (this.debug.stalkerOldSpeed ? 1 : Config.Stalker.pursuitSpeedScale),
                randomFor: (tile) => {
                    const rng = new RandomGenerator(`${this.seed}/stalker/${tile.x},${tile.y}`);
                    return () => rng.random();
                },
            },
        };
        this.spawnEnv = env;
        let player: Player | null = null;
        for (const spawn of spawnListFromSkeleton(options.entitiesOptions)) {
            const entity = spawnEntity(spawn, env);
            this.registry.add(entity);
            if (entity instanceof Player) player = entity;
        }
        if (!player) throw new Error('Level: the skeleton spawned no player');
        this.player = player;
        this.initialSentryCount = this.registry.count(EntityType.Sentry);
        this.initialStalkerCount = this.registry.count(EntityType.Stalker);
        if (this.debug.motes) this.moteField = this.scatterMotes();
        this.stalkerFx = new StalkerFxLayer(this.containers.fxContainer, this.containers.preEntitiesContainer);
        DebugOverlay.current?.markBuild(BuildPhase.Visuals); // wall renderer, entities, player
    }

    /** The walls as the LIDAR (and Sentry Echoes) walk them. */
    getLidarSurface(): LidarSurface {
        return this.lidarSurface;
    }

    private createLevelEdges(world: planck.World) {
        // One closed chain per smooth contour loop (ghost-vertex smoothing at every joint)
        const body = PhysicsUtils.createChainsBodyFromLoops(world, { 
            loops: this.contours.loops, 
            edgeFixture: {
                restitution: Config.Physics.Edge.restitution,
                friction: 0,
                filterCategoryBits: Config.Physics.Collision.categoryEdge,
                filterMaskBits: Config.Physics.Collision.categoryPlayer
                    | Config.Physics.Collision.categorySentry
                    | Config.Physics.Collision.categoryStalker
            } 
        });

        // Set user data for the body in a self-referential way
        body.setUserData({ 
            type: BodyType.Edges,
        } as EntityUserData);

        return body;
    }

    /**
     * Syncs debug geometry with the `?debug` flags: the wall rim follows `showWallRim` (Wall Rim button); the smooth
     * contour wireframe follows `showContourWireframe` (Wireframe button, built lazily). Runs on every build, so a
     * new level starts with whatever the overlay has on.
     */
    applyDebugGeometryVisibility() {
        const { showWallRim, showContourWireframe } = this.debug;
        this.wallRenderer?.setRimVisible(showWallRim);

        if (showContourWireframe && !this.contourGraphics) {
            this.contourGraphics = this.createContourWireframe();
            this.containers.levelGeometryContainer.addChild(this.contourGraphics);
        }
        if (this.contourGraphics) this.contourGraphics.visible = showContourWireframe;

        this.containers.levelGeometryContainer.visible = showContourWireframe;
    }

    private createContourWireframe(): PIXI.Graphics {
        const { edges, loops } = this.contours;
        const ppm = Config.PixelsPerMeter;

        const g = new PIXI.Graphics();
        for (const e of edges) {
            g.moveTo(e.a.x * ppm, e.a.y * ppm).lineTo(e.b.x * ppm, e.b.y * ppm);
        }
        g.stroke({ width: 1, color: 0x00ffff });
        // Dots at piece joints (arc/line boundaries)
        for (const loop of loops) for (const piece of loop.pieces) g.circle(piece.a.x * ppm, piece.a.y * ppm, 1.5);
        g.fill({ color: 0xffff00 });
        return g;
    }

    /** One fixed physics step, right before `world.step()`: per-step entity logic (`BaseEntity.beginStep`). Allocation-free. */
    fixedUpdate(step: number) {
        const all = this.registry.all();
        for (let i = 0; i < all.length; i++) {
            all[i].beginStep(step);
        }
    }

    /**
     * Once per rendered frame, after the physics steps: entity visuals, interpolated by `alpha` (where the frame
     * sits between the last two steps). Allocation-free.
     */
    update(deltaTime: number, alpha: number) {
        const all = this.registry.all();
        for (let i = 0; i < all.length; i++) {
            all[i].update(deltaTime, alpha);
        }
        this.stalkerFx.update(deltaTime);
    }

    private scatterMotes(): MoteField {
        return new MoteField(scatterMotes(this.map, this.wallGrid, this.seed), this.wallGrid, Config.Player.radius);
    }

    /** Every frame, after the lightmap is drawn: the motes, unless the `?debug` Motes button has them off. In masked play, those a pulse hit glow. */
    updateMotes(deltaTime: number, corner: Readonly<Point>, zoom: number, lightmap: PIXI.Texture, masked: boolean): void {
        const on = this.debug.motes;
        if (!on && !this.motes) return;
        this.moteField ??= this.scatterMotes();
        this.motes ??= new MoteLayer(this.moteField, this.containers.motesContainer, lightmap);
        this.motes.visible = on;
        if (!on) return;
        const { x, y } = this.player.sprite;
        this.motes.collect(deltaTime, x / Config.PixelsPerMeter, y / Config.PixelsPerMeter, this.gameplayActive() ? moteReach(this.player.lightHealth()) : 0);
        this.motes.showGlow(masked ? (this.player.isAscended() ? AscendantConfig.sonar.gradient : LidarConfig.colorGradient) : null);
        this.motes.update(deltaTime, corner, zoom, lightmap);
    }

    /** A sonar wave from (x, y) meters through the motes (looks only). The `?debug` Waves button turns them off. */
    startMoteWave(kind: MoteWaveKind, x: number, y: number): void {
        if (!this.debug.motes || !this.debug.moteWaves) return;
        this.moteField?.startWave(kind, x, y);
    }

    /** Motes collected in this cave, for the `?debug` panel; null while they were never on. */
    moteCounts(): { collected: number; total: number } | null {
        return this.moteField && { collected: this.moteField.collected, total: this.moteField.total };
    }

    /**
     * Opens an exit group: gently removes its switch and dissolves its gates. The entities leave the
     * registry synchronously, so a repeat press (a duplicate contact in the same step) finds nothing.
     * @returns true when this press opened the group, false when it was already open.
     */
    onSwitchPressed(groupId: number): boolean {
        const scratch = this.groupScratch;
        scratch.length = 0;
        const switches = this.registry.ofType(EntityType.Switch);
        for (let i = 0; i < switches.length; i++) if (switches[i].groupId === groupId) scratch.push(switches[i]);
        const gates = this.registry.ofType(EntityType.Gate);
        for (let i = 0; i < gates.length; i++) if (gates[i].groupId === groupId) scratch.push(gates[i]);
        if (scratch.length === 0) return false;
        this.nav.unblockGroup(groupId);

        this.sweepGateRing(scratch);

        // Collected first because removal splices the live buckets
        for (const entity of scratch) {
            if (entity instanceof Gate) {
                // Instantly remove gates, dissolving each tile into particles of the pair's color (no screenshake)
                this.spawnGateDissolve(entity);
                this.destroyEntity(entity);
            } else {
                // Gently destroy the switch
                this.gentlyDestroyEntity(entity);
            }
        }
        scratch.length = 0;
        return true;
    }

    /**
     * The current LIDAR pulse's front this frame (`LidarManager.onPulseFront`, once per frame after the physics
     * steps): the motes ride a new one, and every Stalker hears it or is hit by it. A hit sprays sparks away from the pulse and leaves an
     * afterimage; a kill collapses, then bursts, maps every wall around it (`LidarManager.revealArea`) and is gone.
     */
    onPulseFront(front: Readonly<PulseFront>): void {
        if (this.moteTracker.isNew(front)) this.startMoteWave('lidar', front.originX, front.originY);
        const stalkers = this.registry.ofType(EntityType.Stalker);
        if (stalkers.length === 0) return;
        const killed = this.killScratch;
        killed.length = 0;
        for (let i = 0; i < stalkers.length; i++) {
            const stalker = stalkers[i];
            if (!(stalker instanceof Stalker)) continue;
            const outcome = stalker.onPulseFront(front);
            if (outcome !== 'none') this._stalkerHits++;
            if (outcome === 'hit') this.stalkerHit(stalker, front.originX, front.originY);
            else if (outcome === 'killed') killed.push(stalker);
        }
        // Collected first because removal splices the live bucket
        for (const stalker of killed) this.killStalker(stalker, front.originX, front.originY);
        killed.length = 0;
    }

    /**
     * `?debug` Stalker buttons (#184 play-tests): `spawn` puts a Stalker a few meters from the player (in open
     * cave); `hit` and `kill` land one or every remaining LIDAR hit on the nearest Stalker, as if from the player.
     * Returns false when there was nothing to do (no room to spawn, no Stalker left).
     */
    debugStalker(action: 'spawn' | 'hit' | 'kill'): boolean {
        const p = this.player.body!.getPosition();
        if (action === 'spawn') return this.debugSpawnStalker(p);
        let nearest: Stalker | null = null;
        let best = Infinity;
        for (const entity of this.registry.ofType(EntityType.Stalker)) {
            if (!(entity instanceof Stalker) || entity.destroyed) continue;
            const q = entity.body!.getPosition();
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d < best) { best = d; nearest = entity; }
        }
        if (!nearest) return false;
        for (let left = action === 'kill' ? nearest.hitsLeft : 1; left > 0; left--) {
            const outcome = nearest.debugHit(p.x, p.y);
            if (outcome === 'hit') this.stalkerHit(nearest, p.x, p.y);
            else if (outcome === 'killed') this.killStalker(nearest, p.x, p.y);
        }
        return true;
    }

    private debugSpawnStalker(p: Readonly<Point>): boolean {
        const preset = StalkerLooks[this.spawnEnv.stalkerLook];
        const dist = 3.5;
        const dir = { x: 0, y: 0 };
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            dir.x = Math.cos(a);
            dir.y = Math.sin(a);
            if (this.raycastWalls(p, dir, dist + 1.2)) continue; // keep its body (and a margin) clear of rock
            const center = { x: p.x + dir.x * dist, y: p.y + dir.y * dist };
            const position = { x: center.x - preset.sprite.widthInMeters / 2, y: center.y - preset.sprite.heightInMeters / 2 };
            this.registry.add(spawnEntity({ type: EntityType.Stalker, position, props: {} }, this.spawnEnv));
            return true;
        }
        return false;
    }

    /** A hit it survives: sparks thrown away from the pulse origin (ox, oy), the LIDAR's afterimage, the hit sound. */
    private stalkerHit(stalker: Stalker, ox: number, oy: number): void {
        const p = stalker.body!.getPosition();
        const ppm = Config.PixelsPerMeter;
        const at = { x: p.x * ppm, y: p.y * ppm };
        const fx = this.containers.fxContainer;
        this.services.particles.playBurst(fx, 'StalkerHitSparks', at, undefined, awayAngleDegrees(ox, oy, p.x, p.y));
        this.services.particles.playBurst(fx, 'StalkerHitBurst', at);
        this.stalkerFx.hitFlash(at.x, at.y);
        this.stalkerFx.afterimage(stalker.silhouette());
        this.services.audio.playSfx('stalkerHit');
    }

    /**
     * The killing hit: the body goes at once (nothing more can sting), the husk collapses for a beat with the hit
     * sound, then the burst lands (`stalkerBurst`); the cave's last Stalker fires the clear reward with it.
     */
    private killStalker(stalker: Stalker, ox: number, oy: number): void {
        const { x, y } = stalker.body!.getPosition();
        const silhouette = stalker.silhouette();
        const away = awayAngleDegrees(ox, oy, x, y);
        this.gentlyDestroyEntity(stalker);
        const last = !this.stalkersClearedFired && this.initialStalkerCount > 0 && this.registry.count(EntityType.Stalker) === 0;
        if (last) this.stalkersClearedFired = true;
        this.services.audio.playSfx('stalkerHit');
        this.stalkerFx.collapse(silhouette, () => {
            this.stalkerBurst(x, y, away);
            if (last) this.onStalkersCleared?.(x, y);
        });
    }

    /** The death burst at (x, y) meters: flash, shards away from the pulse, spray, embers, rings, red reveal, scorch. */
    private stalkerBurst(x: number, y: number, awayDegrees: number): void {
        const C = Config.Stalker;
        const ppm = Config.PixelsPerMeter;
        const at = { x: x * ppm, y: y * ppm };
        const fx = this.containers.fxContainer;
        this.services.audio.playSfx('stalkerDeath');
        this.stalkerFx.flash(at.x, at.y);
        this.stalkerFx.scorch(at.x, at.y);
        this.services.particles.playBurst(fx, 'StalkerShards', at, undefined, awayDegrees);
        this.services.particles.playBurst(fx, 'StalkerBurst', at);
        this.services.particles.playBurst(fx, 'StalkerEmbers', at);
        this.lidarManager.ring(x, y, C.lidarHit.ring, C.color);
        this.lidarManager.ring(x, y, C.deathReveal.ring, C.color);
        this.startMoteWave('stalkerDeath', x, y);
        this.lidarManager.revealArea(this.lidarSurface, x, y, C.deathReveal.radius, C.deathReveal.speed, C.revealGradient);
    }

    /** Each live Stalker's mode and hits left, in spawn order (`?debug` readout, 4 Hz). */
    stalkerStates(): { mode: string; hp: number }[] {
        const out: { mode: string; hp: number }[] = [];
        for (const entity of this.registry.ofType(EntityType.Stalker)) {
            if (entity instanceof Stalker) out.push({ mode: entity.mode, hp: entity.hitsLeft });
        }
        return out;
    }

    /**
     * Wander Mode switched on mid-cave (`World`): every Stalker leaves quietly, with no burst, reveal or clear reward.
     * Returns how many left.
     */
    removeStalkers(): number {
        const stalkers = [...this.registry.ofType(EntityType.Stalker)];
        for (const stalker of stalkers) this.gentlyDestroyEntity(stalker);
        return stalkers.length;
    }

    private spawnGateDissolve(gate: Gate) {
        const center = gate.body?.getPosition();
        if (!center) return;
        const feel = Config.GameFeel.GateDissolve;
        const tint = ColorUtils.lighten(gate.color, feel.tintLighten);
        const at = { x: center.x * Config.PixelsPerMeter, y: center.y * Config.PixelsPerMeter };
        for (const burst of feel.bursts) this.services.particles.playBurst(this.containers.postEntitiesContainer, burst, at, tint);
    }

    /** One ring in the pair's color from the opening group's gate centre out past its farthest gate (#200). */
    private sweepGateRing(group: readonly BaseEntity[]) {
        let sx = 0, sy = 0, n = 0, color = 0;
        for (const entity of group) {
            const p = entity instanceof Gate ? entity.body?.getPosition() : undefined;
            if (!p) continue;
            sx += p.x; sy += p.y; n++;
            color = (entity as Gate).color;
        }
        if (n === 0) return;
        const cx = sx / n, cy = sy / n;
        let reach = 0;
        for (const entity of group) {
            const p = entity instanceof Gate ? entity.body?.getPosition() : undefined;
            if (p) reach = Math.max(reach, Math.hypot(p.x - cx, p.y - cy));
        }
        const feel = Config.GameFeel.GateDissolve;
        this.lidarManager.ring(cx, cy, { ...feel.ring, to: reach + feel.ringOvershoot }, ColorUtils.lighten(color, feel.tintLighten));
    }

    gentlyDestroyEntity(entity: BaseEntity) {
        // Gently remove the entity
        entity.gentlyDestroy(this.physicsManager);
        this.registry.remove(entity);
    }

    destroyEntity(entity: BaseEntity) {
        // Instantly remove the entity
        entity.destroy(this.physicsManager);
        this.registry.remove(entity);
    }

    destroy() {
        this.motes?.destroy();
        this.motes = null;
        this.stalkerFx.destroy();

        // Destroy the edges body
        if (this.edgesBody && this.edgesBody.getWorld()) {
            this.physicsManager.destroyBody(this.edgesBody);
            this.edgesBody = null;
        }

        // Destroy the rounded wall Graphics (GPU geometry; no textures are created)
        this.wallRenderer?.destroy();
        this.wallRenderer = null;

        // Destroy the debug contour wireframe
        if (this.contourGraphics) {
            this.contourGraphics.destroy();
            this.contourGraphics = null;
        }

        // Destroy all entities (player included): sprites, lights, effects; bodies are queued
        const all = this.registry.all();
        for (let i = 0; i < all.length; i++) {
            all[i].destroy(this.physicsManager);
        }
        this.registry.clear();
    }

    getPlayer(): Player {
        return this.player;
    }

    /** Number of Sentries this cave spawned with (drives the HUD pips / map-reveal target). */
    getInitialSentryCount(): number {
        return this.initialSentryCount;
    }

    /** True while the sentry is still live in this level (false once collected/destroyed). */
    hasSentry(entity: BaseEntity): boolean {
        return entity.type === EntityType.Sentry && this.registry.has(entity);
    }

    getSeed(): string {
        return this.seed;
    }

    getWidth(): number {
        return this.dimensions.width;
    }

    getHeight(): number {
        return this.dimensions.height;
    }

    /** Closed contour loops (true line/arc pieces) shared by walls and the map reveal. */
    getContourLoops(): ContourGeometry['loops'] {
        return this.contours.loops;
    }

    /** Hides wall chunks outside the camera view (world px); returns how many are hidden (#151). */
    cullWalls(viewX: number, viewY: number, viewWidth: number, viewHeight: number): number {
        return this.wallRenderer?.cull(viewX, viewY, viewWidth, viewHeight) ?? 0;
    }

    /** Wall chunk meshes in this cave (`?debug`). */
    wallChunkCount(): number {
        return this.wallRenderer?.chunkCount ?? 0;
    }

    getLightCollision(): LightCollisionData {
        return this.lightCollision;
    }
    
    getPhysicsWorld(): planck.World {
        return this.physicsWorld;
    }

    raycastWalls(origin: Readonly<Point>, direction: Readonly<Point>, maxT: number, out?: GridRayHit): GridRayHit | null {
        return this.wallGrid.raycast(origin.x, origin.y, direction.x, direction.y, maxT, out);
    }

    getPlayerPosition(): Readonly<Point> {
        return this.player.body!.getPosition();
    }

    /** LIDAR hits landed on this cave's Stalkers, kills included (the onboarding `Coach`'s first-hit line, #256). */
    get stalkerHitsLanded(): number {
        return this._stalkerHits;
    }

    /** Meters from the player to the nearest live Stalker, through rock (Infinity with none): the CRT presence, #143. */
    nearestStalkerDistance(): number {
        const stalkers = this.registry.ofType(EntityType.Stalker);
        if (stalkers.length === 0 || !this.player.body) return Infinity;
        const p = this.player.body.getPosition();
        let best = Infinity;
        for (let i = 0; i < stalkers.length; i++) {
            const body = stalkers[i].body;
            if (!body) continue;
            const q = body.getPosition();
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d < best) best = d;
        }
        return best;
    }

    entitiesNear(center: Readonly<Point>, radius: number, out: BaseEntity[], type?: EntityType): BaseEntity[] {
        return this.registry.near(center, radius, out, type);
    }

    isGameplayActive(): boolean {
        return this.gameplayActive();
    }
}
