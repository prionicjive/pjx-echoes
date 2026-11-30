// Level.ts
/**
 * One playable level: turns a LevelSkeleton (entity positions) and ContourGeometry (cave walls) into the
 * physics chain body, light/LIDAR collision data, rounded wall renderer and every entity, and destroys
 * all of it again. Map generation lives in LevelUtils / MapUtils, not here.
 *
 * @module Level
 */

import * as PIXI from 'pixi.js';
import * as planck from 'planck';
import { Config } from '../config/Config';
import { EntityType, BodyType } from '../entities/types';
import { Anti } from '../entities/Anti';
import { BaseEntity, EntityUserData } from '../entities/BaseEntity';
import { Exit } from '../entities/Exit';
import { Player } from '../entities/Player';
import { Sentry } from '../entities/Sentry';
import { Torch } from '../entities/Torch';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import { Point } from '../utils/types';
import { LevelContext } from './LevelContext';
import { LevelSkeleton } from './LevelSkeleton';
import { Gate } from '../entities/Gate';
import { Switch } from '../entities/Switch';
import { PerfOverlay, BuildPhase } from '../dev/PerfOverlay';
import { PhysicsManager } from '../physics/PhysicsManager';
import { ExitGroup } from './ExitGroup';
import { LidarManager } from '../lidar/LidarManager';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { toPlanckSegments } from '../utils/ContourAdapters';
import { LightCollisionData, createLightCollisionData } from '../utils/SpatialGrid';
import { ParticleEffectManager } from '../particles/ParticleEffectManager';
import { ColorUtils } from '../utils/ColorUtils';
import { CaveWallRenderer } from './CaveWallRenderer';

export interface LevelOptions {
    physicsWorld: planck.World;
    physicsManager: PhysicsManager;
    containers: LevelContainers;
    /** Smooth contour tessellation: drives physics, lights, LIDAR and map reveal. */
    contours: ContourGeometry;
    entitiesOptions: LevelSkeleton;
    seed: string;
    lidarManager: LidarManager;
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
 * the player and every entity, plus the exit/gate/switch groups that tie them together.
 */
export class Level implements LevelContext {
    private lidarManager: LidarManager;
    private player: Player | null;
    private exits: Exit[];
    private exitGroups: Map<number, { exit: Exit; gates: Gate[]; switchEntity: Switch | null }> = new Map();
    private gates: Gate[];
    private switches: Switch[];
    private torches: Torch[];
    private antiEntities: Anti[];
    private sentries: Sentry[];
    private contours: ContourGeometry;
    private lightCollision: LightCollisionData;
    private edgesBody: planck.Body | null = null;
    private wallRenderer: CaveWallRenderer | null = null;
    private contourGraphics: PIXI.Graphics | null = null;
    private dimensions: { width: number; height: number };
    private physicsWorld: planck.World;
    private physicsManager: PhysicsManager;
    private containers: LevelContainers;
    private seed: string;
    private initialSentryCount = 0;

    constructor(
        options: LevelOptions
    ) {
        // Store LevelContext related things
        this.contours = options.contours;
        this.lightCollision = createLightCollisionData(toPlanckSegments(options.contours.edges));
        this.physicsWorld = options.physicsWorld;
        this.physicsManager = options.physicsManager;
        this.lidarManager = options.lidarManager;

        // Store the seed
        this.seed = options.seed;

        // Store the containers
        this.containers = options.containers;

        // Store the dimensions of the level
        this.dimensions = {...options.entitiesOptions.dimensions};

        // Store references to the various level entities
        this.player = null;
        this.exits = [];
        this.gates = [];
        this.switches = [];
        this.torches = [];
        this.antiEntities = [];
        this.sentries = [];

        // Create the edges collision data
        this.edgesBody = this.createLevelEdges(options.physicsWorld);
        PerfOverlay.current?.markBuild(BuildPhase.Physics); // light collision grid + physics chain body

        // Smooth rock fill (and optional rim) built from the same contours as physics and light
        this.wallRenderer = new CaveWallRenderer(this.contours, this.dimensions, this.containers.wallsContainer);

        this.applyDebugGeometryVisibility();

        // Create the exit groups
        this.createExitGroups(
            [...options.entitiesOptions.exitGroups], 
            this.containers
        );
        
        // Create the other various entities
        this.torches = this.createTorches(
            [...options.entitiesOptions.torchPositions], 
            this.containers);

        this.antiEntities = this.createAntiEntities(
            [...options.entitiesOptions.antiPositions], 
            this.containers
        );
        
        this.sentries = this.createSentries(
            [...options.entitiesOptions.sentryPositions], 
            this.containers
        );
        this.initialSentryCount = this.sentries.length;

        // Lastly, create the player
        this.player = this.createPlayer(
            {...options.entitiesOptions.playerSpawnPosition},
            this.containers
        ); 
        PerfOverlay.current?.markBuild(BuildPhase.Visuals); // wall renderer, entities, player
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
     * Syncs debug geometry with Config.Debug: the wall rim follows `showWallRim` (key 2); the smooth
     * contour wireframe follows `showContourWireframe` (key 5, built lazily).
     */
    applyDebugGeometryVisibility() {
        this.wallRenderer?.setRimVisible(Config.Debug.showWallRim);

        if (Config.Debug.showContourWireframe && !this.contourGraphics) {
            this.contourGraphics = this.createContourWireframe();
            this.containers.levelGeometryContainer.addChild(this.contourGraphics);
        }
        if (this.contourGraphics) this.contourGraphics.visible = Config.Debug.showContourWireframe;

        this.containers.levelGeometryContainer.visible = Config.Debug.showContourWireframe;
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

    private createPlayer(
        spawnPoint: Point,
        containers: LevelContainers
    ): Player {
        const entity = new Player({
            spawnPoint: {...spawnPoint},
            containers: {
                containerForEntity: containers.entitiesContainer,
                containerForParticleEffects: containers.preEntitiesContainer
            },
            levelContext: this,
            onFireLidar: (origin) => this.lidarManager.fire(origin, this.getLightCollision()),
        });

        return entity;
    }

    private createExitGroups(exitGroups: ExitGroup[], containers: LevelContainers) {
        // Create exit groups
        exitGroups.forEach(group => {
            // Create exit
            const exit = new Exit({
                spawnPoint: {...group.exitPosition},
                containers: { containerForEntity: containers.entitiesContainer },
                levelContext: this,
                groupId: group.id
            });
            
            // Create gates
            const gates = group.gatesPositions.map(gatePos => {
                const gate = new Gate({
                    spawnPoint: {...gatePos},
                    containers: { containerForEntity: containers.entitiesContainer },
                    levelContext: this,
                    color: group.color, // Pass color to gate
                    groupId: group.id
                });
                
                return gate;
            });
            
            // Create switch
            const switchEntity = !group.switchPosition ? null : new Switch({
                spawnPoint: {...group.switchPosition},
                containers: { 
                    containerForEntity: containers.entitiesContainer,
                    containerForParticleEffects: containers.preEntitiesContainer 
                },
                levelContext: this,
                color: group.color, // Pass color to switch
                groupId: group.id
            });
            
            // Store the entities to the proper slots of the exit group
            this.exitGroups.set(group.id, {
                exit,
                gates,
                switchEntity: switchEntity
            });
            
            // Add the entities to the corresponding lists
            this.exits.push(exit);
            this.gates.push(...gates);
            if (switchEntity) this.switches.push(switchEntity);
        });
    }

    private createTorches(
        positions: Point[], 
        containers: LevelContainers, 
    ): Torch[] {
        const torches: Torch[] = [];
        
        for (const position of positions) {
            const entity = new Torch({
                spawnPoint: {...position},
                containers: { 
                    containerForEntity: containers.entitiesContainer,
                    containerForParticleEffects: containers.preEntitiesContainer
                },
                levelContext: this
            });

            torches.push(entity);
        }

        return torches;
    }

    private createAntiEntities(
        positions: Point[], 
        containers: LevelContainers, 
    ) {
        const antiEntities: Anti[] = [];
        
        for (const position of positions) {
            const anti = new Anti({
                spawnPoint: {...position},
                containers: { containerForEntity: containers.entitiesContainer },
                levelContext: this
            });

            antiEntities.push(anti);
        }

        return antiEntities;
    }

    private createSentries(
        positions: Point[], 
        containers: LevelContainers, 
    ) {
        const sentries: Sentry[] = [];
        
        for (const position of positions) {
            const initialVelocity = PhysicsUtils.randomUnitVector().mul(Config.Sentry.maxSpeed);
            const sentry = new Sentry({
                spawnPoint: {...position}, 
                containers: {
                    containerForEntity: containers.entitiesContainer,
                    containerForParticleEffects: containers.postEntitiesContainer,
                },
                initialVelocity,
                levelContext: this
            });

            sentries.push(sentry);
        }

        return sentries;
    }

    /**
     * Updates all entities in the level (e.g., for animation or effects).
     */
    update(deltaTime: number) {
        // Combine all entities into a single array
        const allEntities = [
            this.player!,
            ...this.torches, 
            ...this.antiEntities, 
            ...this.exits,
            ...this.gates,
            ...this.switches,
            ...this.sentries
        ];
        
        // Update each entity
        allEntities.forEach((entity) => {
            entity.update(deltaTime);
        });
    }

    onSwitchPressed(groupId: number) {
        const exitGroup = this.exitGroups.get(groupId);
        if (!exitGroup) return;

        // Remove the group first to prevent re-triggering before entities are fully destroyed
        this.exitGroups.delete(groupId);

        // Gently destroy the switch
        if (exitGroup.switchEntity) this.gentlyDestroyEntity(exitGroup.switchEntity);

        // Instantly remove gates, dissolving each tile into particles of the pair's color (no screenshake)
        for (const gate of exitGroup.gates) {
            this.spawnGateDissolve(gate);
            this.destroyEntity(gate);
        }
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
        this.removeEntity(entity);
    }

    destroyEntity(entity: BaseEntity) {
        // Instantly remove the entity
        entity.destroy(this.physicsManager);
        this.removeEntity(entity);
    }

    private removeEntity(entity: BaseEntity) {
        // Now, remove the entity from the correct array
        switch (entity.type) {
            case EntityType.Torch:
                this.torches = this.torches.filter((torch) => torch !== entity as Torch);
                break;
            case EntityType.Anti:
                this.antiEntities = this.antiEntities.filter((anti) => anti !== entity as Anti);
                break;
            case EntityType.Exit:
                this.exits = this.exits.filter((exit) => exit !== entity as Exit);
                break;
            case EntityType.Gate:
                this.gates = this.gates.filter((gate) => gate !== entity as Gate);
                break;
            case EntityType.Switch:
                this.switches = this.switches.filter((switchEntity) => switchEntity !== entity as Switch);
                break;    
            case EntityType.Sentry:
                this.sentries = this.sentries.filter((sentry) => sentry !== entity as Sentry);
                break;
        }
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

        // Destroy all entities
        this.player?.destroy(this.physicsManager);

        this.torches.forEach((torch) => {
            torch.destroy(this.physicsManager);
        });
        this.torches = [];

        this.antiEntities.forEach((anti) => {
            anti.destroy(this.physicsManager);
        });
        this.antiEntities = [];

        this.exits.forEach((exit) => {
            exit.destroy(this.physicsManager);
        });
        this.exits = [];

        this.gates.forEach((gate) => {
            gate.destroy(this.physicsManager);
        });
        this.gates = [];

        this.switches.forEach((switchEntity) => {
            switchEntity.destroy(this.physicsManager);
        });
        this.switches = [];

        this.sentries.forEach((sentry) => {
            sentry.destroy(this.physicsManager);
        });
        this.sentries = [];

        // Vanquish the exit groups
        this.exitGroups = new Map();
    }

    getPlayer(): Player {
        return this.player!;
    }

    /** Number of Sentries this cave spawned with (drives the HUD pips / map-reveal target). */
    getInitialSentryCount(): number {
        return this.initialSentryCount;
    }

    /** True while the sentry is still live in this level (false once collected/destroyed). */
    hasSentry(entity: BaseEntity): boolean {
        return this.sentries.includes(entity as Sentry);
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
}
