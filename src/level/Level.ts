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
import { Config } from '../config/Config';
import { EntityType, BodyType } from '../entities/types';
import { BaseEntity, EntityUserData } from '../entities/BaseEntity';
import { Player } from '../entities/Player';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import type { Point } from '../utils/types';
import type { LevelContext, LevelServices } from './LevelContext';
import { LevelSkeleton } from './LevelSkeleton';
import { Gate } from '../entities/Gate';
import { DebugOverlay, BuildPhase } from '../dev/DebugOverlay';
import { PhysicsManager } from '../physics/PhysicsManager';
import { LidarManager } from '../lidar/LidarManager';
import { buildLidarSurface, type LidarSurface } from '../lidar/LidarSurface';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { GridRayHit, LightCollisionData, SpatialGrid, createLightCollisionData } from '../utils/SpatialGrid';
import { ParticleEffectManager } from '../particles/ParticleEffectManager';
import { ColorUtils } from '../utils/ColorUtils';
import type { DebugFlags } from '../core/DebugFlags';
import { CaveWallRenderer } from './CaveWallRenderer';
import { EntityRegistry } from './EntityRegistry';
import { spawnListFromSkeleton } from './EntitySpawn';
import { spawnEntity, type SpawnEnv } from './EntityFactories';

export interface LevelOptions {
    physicsWorld: planck.World;
    physicsManager: PhysicsManager;
    containers: LevelContainers;
    /** Smooth contour tessellation: drives physics, lights, LIDAR and map reveal. */
    contours: ContourGeometry;
    entitiesOptions: LevelSkeleton;
    seed: string;
    lidarManager: LidarManager;
    services: LevelServices;
    /** `?debug` flags (read-only): wall rim and contour wireframe visibility. */
    debug: DebugFlags;
}

export interface LevelContainers {
    levelGeometryContainer: PIXI.Container;
    wallsContainer: PIXI.Container;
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
    private readonly debug: DebugFlags;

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

        // Spawn every entity in skeleton order (exit groups, torches, antis, Sentries, player last = on top)
        const env: SpawnEnv = {
            ctx: this,
            containers: this.containers,
            fireLidar: (origin) => this.lidarManager.fire(origin, this.lidarSurface),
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
                filterMaskBits: Config.Physics.Collision.categoryPlayer | Config.Physics.Collision.categorySentry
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

    private spawnGateDissolve(gate: Gate) {
        const center = gate.body?.getPosition();
        if (!center) return;

        ParticleEffectManager.instance.playBurst(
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
}
