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
import type { PulseFront } from '../lidar/PulseFront';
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
import { MicroLife } from './MicroLife';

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
    /** How fast the player's light fades while playing (meters per second; World picks the practice rate in rooms). */
    lightFadePerSecond: number;
    /**
     * The last Stalker of a cave that spawned any just died at (x, y) meters (once per level). World decides the
     * reward (masked play: `revealCleared` and a wider view).
     */
    onStalkersCleared?(x: number, y: number): void;
    /** Read every frame: dust motes drift in the light only in masked play (`MicroLife`, #154). */
    showDust(): boolean;
}

export interface LevelContainers {
    levelGeometryContainer: PIXI.Container;
    wallsContainer: PIXI.Container;
    /** The player's trail: outside the entity group, so masked play never masks it. */
    playerTrailContainer: PIXI.Container;
    preEntitiesContainer: PIXI.Container;
    entitiesContainer: PIXI.Container;
    postEntitiesContainer: PIXI.Container;
    /** The LIDAR layer (unmasked): contour glints (#154). */
    lidarContainer: PIXI.Container;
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
    /** Dust in the light and contour glints (#154). */
    private readonly microLife: MicroLife;

    constructor(
        options: LevelOptions
    ) {
        // Store LevelContext related things
        this.contours = options.contours;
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
            fireLidar: (origin) => this.lidarManager.fire(origin, this.lidarSurface),
            lightFadePerSecond: options.lightFadePerSecond,
            sentryLook: this.debug.sentryLook,
            stalkerLook: this.debug.stalkerLook,
            stalker: {
                nav: this.nav,
                strategy: () => (this.debug.stalkerAlwaysKnows ? 'alwaysKnows' : 'senses'),
                randomFor: (tile) => {
                    const rng = new RandomGenerator(`${this.seed}/stalker/${tile.x},${tile.y}`);
                    return () => rng.random();
                },
            },
        };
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
        this.microLife = new MicroLife({
            services: this.services,
            dustContainer: this.containers.preEntitiesContainer,
            glintContainer: this.containers.lidarContainer,
            loops: this.contours.loops,
            blocked: (ox, oy, dx, dy, maxT) => this.wallGrid.raycast(ox, oy, dx, dy, maxT) !== null,
            showDust: options.showDust,
        });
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
        this.microLife.update(this.player.sprite.x, this.player.sprite.y);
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
     * steps): every Stalker hears it or is hit by it. A hit flashes a ring on the LIDAR layer; a kill bursts, maps
     * every wall around it (`LidarManager.revealArea`) and removes it.
     */
    onPulseFront(front: Readonly<PulseFront>): void {
        this.microLife.onPulseFront(front);
        const stalkers = this.registry.ofType(EntityType.Stalker);
        if (stalkers.length === 0) return;
        const killed = this.killScratch;
        killed.length = 0;
        for (let i = 0; i < stalkers.length; i++) {
            const stalker = stalkers[i];
            if (!(stalker instanceof Stalker)) continue;
            const outcome = stalker.onPulseFront(front);
            if (outcome === 'none') continue;
            if (outcome === 'killed') {
                killed.push(stalker);
                continue;
            }
            // A small spray of sparks (owner: no ring on a hit; the death keeps its rings)
            const p = stalker.body!.getPosition();
            const ppm = Config.PixelsPerMeter;
            this.services.particles.playBurst(this.containers.postEntitiesContainer, 'StalkerHitBurst', { x: p.x * ppm, y: p.y * ppm });
            this.services.audio.playSfx('stalkerHit');
        }
        // Collected first because removal splices the live bucket
        let lastX = 0, lastY = 0;
        for (const stalker of killed) {
            const p = stalker.body!.getPosition();
            lastX = p.x;
            lastY = p.y;
            this.killStalker(stalker);
        }
        const any = killed.length > 0;
        killed.length = 0;
        if (any && !this.stalkersClearedFired && this.initialStalkerCount > 0 && this.registry.count(EntityType.Stalker) === 0) {
            this.stalkersClearedFired = true;
            this.onStalkersCleared?.(lastX, lastY);
        }
    }

    /**
     * Maps the whole cave from (x, y) meters, through rock, as one LIDAR-style wave on the Stalker's reveal gradient
     * (#123): its radius reaches the farthest corner of the cave, so every wall not mapped yet lights up.
     */
    revealCleared(x: number, y: number): void {
        const C = Config.Stalker;
        const { width, height } = this.dimensions; // tiles are 1 m
        const radius = Math.max(Math.hypot(x, y), Math.hypot(width - x, y), Math.hypot(x, height - y), Math.hypot(width - x, height - y));
        this.lidarManager.ring(x, y, C.clearReveal.ring, C.revealGradient.start.color);
        this.lidarManager.revealArea(this.lidarSurface, x, y, radius, C.clearReveal.speed, C.revealGradient);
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

    private killStalker(stalker: Stalker): void {
        const C = Config.Stalker;
        const { x, y } = stalker.body!.getPosition();
        const ppm = Config.PixelsPerMeter;
        this.services.audio.playSfx('stalkerDeath');
        this.services.particles.playBurst(this.containers.postEntitiesContainer, 'StalkerBurst', { x: x * ppm, y: y * ppm });
        this.lidarManager.ring(x, y, C.lidarHit.ring, C.color);
        this.lidarManager.ring(x, y, C.deathReveal.ring, C.color);
        this.lidarManager.revealArea(this.lidarSurface, x, y, C.deathReveal.radius, C.deathReveal.speed, C.revealGradient);
        this.gentlyDestroyEntity(stalker);
    }

    private spawnGateDissolve(gate: Gate) {
        const center = gate.body?.getPosition();
        if (!center) return;

        this.services.particles.playBurst(
            this.containers.postEntitiesContainer,
            'GateDissolve',
            { x: center.x * Config.PixelsPerMeter, y: center.y * Config.PixelsPerMeter },
            ColorUtils.lighten(gate.color, Config.GameFeel.GateDissolve.tintLighten)
        );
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
        this.microLife.destroy();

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

    entitiesNear(center: Readonly<Point>, radius: number, out: BaseEntity[], type?: EntityType): BaseEntity[] {
        return this.registry.near(center, radius, out, type);
    }

    isGameplayActive(): boolean {
        return this.gameplayActive();
    }
}
