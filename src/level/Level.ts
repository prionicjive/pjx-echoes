// Level.ts
/**
 * Handles procedural level generation, wall and exit tile creation, and rendering.
 * Converts a numeric map into physics bodies and sprites for gameplay.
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
import { EntityUtils } from '../utils/EntityUtils';
import { PhysicsUtils } from '../utils/PhysicsUtils';
import { Point, Segment } from '../utils/types';
import { LevelContext } from './LevelContext';
import { LevelSkeleton } from './LevelSkeleton';
import { SpriteUtils } from '../utils/SpriteUtils';
import { EntitiesConfig } from '../config/EntitiesConfig';
import { Gate } from '../entities/Gate';
import { Switch } from '../entities/Switch';
import { PhysicsManager } from '../physics/PhysicsManager';
import { ExitGroup } from './ExitGroup';
import { LidarManager } from '../lidar/LidarManager';
import type { ContourGeometry } from '../utils/CaveContourUtils';
import { toPlanckSegments } from '../utils/ContourAdapters';
import { LightCollisionData, createLightCollisionData } from '../utils/SpatialGrid';
import { ParticleEffectManager } from '../particles/ParticleEffectManager';
import { ColorUtils } from '../utils/ColorUtils';

export interface LevelOptions {
    renderer: PIXI.Renderer;
    physicsWorld: planck.World;
    physicsManager: PhysicsManager;
    containers: LevelContainers;
    /** Smooth contour tessellation: drives physics, lights, LIDAR and map reveal. */
    contours: ContourGeometry;
    /** Original blocky merged edges (debug wireframe only). */
    blockyEdges: Segment[];
    entitiesOptions: LevelSkeleton;
    seed: string;
    lidarManager: LidarManager;
}

export interface LevelContainers {
    bgContainer: PIXI.Container;
    levelGeometryContainer: PIXI.Container;
    preEntitiesContainer: PIXI.Container;
    entitiesContainer: PIXI.Container;
    postEntitiesContainer: PIXI.Container;
}

/**
 * The Level class generates and manages all static entities for a level,
 * including walls and exit tiles. Handles conversion from map data to
 * physics and rendering objects.
 */
export class Level implements LevelContext {
    private renderer: PIXI.Renderer;
    private lidarManager: LidarManager;
    private player: Player | null;
    private exits: Exit[];
    private exitGroups: Map<number, { exit: Exit; gates: Gate[]; switchEntity: Switch | null }> = new Map();
    private gates: Gate[];
    private switches: Switch[];
    private torches: Torch[];
    private antiEntities: Anti[];
    private sentries: Sentry[];
    private edgesList: Segment[];
    private blockyEdgesList: Segment[];
    private contours: ContourGeometry;
    private lightCollision: LightCollisionData;
    private edgesBody: planck.Body | null = null;
    private tilemapSprite: PIXI.Sprite | null = null;
    private blockyEdgeGraphics: PIXI.Graphics | null = null;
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
        this.edgesList = toPlanckSegments(options.contours.edges);
        this.blockyEdgesList = options.blockyEdges;
        this.lightCollision = createLightCollisionData(this.edgesList);
        this.physicsWorld = options.physicsWorld;
        this.physicsManager = options.physicsManager;
        this.lidarManager = options.lidarManager;

        // Store the seed
        this.seed = options.seed;

        // Store the renderer
        this.renderer = options.renderer;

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

        // Create the edges collision data and (optionally) render it
        const { body: edgesBody, graphics: edgeGraphics } = this.createLevelEdges(options.physicsWorld, this.containers.levelGeometryContainer);
        this.edgesBody = edgesBody;
        this.blockyEdgeGraphics = edgeGraphics;

        // Create each wall (If we determine that to be the case)
        if (Config.Debug.createVisibleWalls) {
            this.tilemapSprite = this.createTilemap(
                [...options.entitiesOptions.wallPositions],
                this.containers.levelGeometryContainer
            );
        }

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
    }

    private createLevelEdges(world: planck.World, container: PIXI.Container) {
        let edgeGraphics: PIXI.Graphics | null = null;
        
        // We may not want to draw the edges
        if (Config.Debug.createVisibleEdges) {
            // Also, while iterating, draw the edges of the walls
            edgeGraphics = new PIXI.Graphics();
            
            for (const edge of this.blockyEdgesList){
                edgeGraphics.moveTo(edge.a.x * Config.PixelsPerMeter, edge.a.y * Config.PixelsPerMeter);
                edgeGraphics.lineTo(edge.b.x * Config.PixelsPerMeter, edge.b.y * Config.PixelsPerMeter);
                edgeGraphics.stroke({width:Config.Edges.thickness, color: Config.Edges.color});
            }
            
            // Add the renderer edges to the proper container
            container.addChild(edgeGraphics);
        }

        // Create single body and multiple fixtures for all the edges of the level
        const id = EntityUtils.generateRandomId(BodyType.Edges);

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

        return { id, body, graphics: edgeGraphics }
    }

    /**
     * Syncs debug geometry with Config.Debug: the baked tilemap + blocky edges follow `showLevelGeometry`
     * (key 2); the smooth contour wireframe follows `showContourWireframe` (key 5, built lazily).
     */
    applyDebugGeometryVisibility() {
        const showBlocky = Config.Debug.showLevelGeometry;
        if (this.tilemapSprite) this.tilemapSprite.visible = showBlocky;
        if (this.blockyEdgeGraphics) this.blockyEdgeGraphics.visible = showBlocky;

        if (Config.Debug.showContourWireframe && !this.contourGraphics) {
            this.contourGraphics = this.createContourWireframe();
            this.containers.levelGeometryContainer.addChild(this.contourGraphics);
        }
        if (this.contourGraphics) this.contourGraphics.visible = Config.Debug.showContourWireframe;

        this.containers.levelGeometryContainer.visible = showBlocky || Config.Debug.showContourWireframe;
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

    private createTilemap(positions: Point[], container: PIXI.Container): PIXI.Sprite | null {
        if (positions.length === 0) return null;
    
        // 1. Calculate the bounds of all positions
        const bounds = positions.reduce((acc, pos) => ({
            minX: Math.min(acc.minX, pos.x),
            minY: Math.min(acc.minY, pos.y),
            maxX: Math.max(acc.maxX, pos.x),
            maxY: Math.max(acc.maxY, pos.y)
        }), { 
            minX: Infinity, 
            minY: Infinity, 
            maxX: -Infinity, 
            maxY: -Infinity 
        });
    
        // 2. Calculate dimensions in tiles and pixels
        const tileWidth = Config.Wall.width * Config.PixelsPerMeter; // Your desired tile size in pixels
        const tileHeight = Config.Wall.height * Config.PixelsPerMeter; // Your desired tile size in pixels
        const widthInTiles = (bounds.maxX - bounds.minX + 1);
        const heightInTiles = (bounds.maxY - bounds.minY + 1);
        const widthInPixels = widthInTiles * tileWidth;
        const heightInPixels = heightInTiles * tileHeight;
    
        // 3. Create a temporary container to hold our sprites
        const tempContainer = new PIXI.Container();
        
        // 5. Create and position each tile's sprite
        for (const pos of positions) {
            const sprite = SpriteUtils.createSprite({
                texture: PIXI.Texture.from(EntitiesConfig.Wall.sprite.texture),
                x: (pos.x - bounds.minX) * tileWidth,
                y: (pos.y - bounds.minY) * tileHeight,
                width: tileWidth,
                height: tileHeight,
                color: EntitiesConfig.Wall.sprite.color
            });
            tempContainer.addChild(sprite);
        }
    
        // 6. Create a render texture and render the container to it
        const renderTexture = PIXI.RenderTexture.create({
            width: widthInPixels,
            height: heightInPixels
        });
        
        // 7. Make sure we have a renderer reference
        this.renderer.render({
            container: tempContainer, 
            target: renderTexture, 
            clear: false
        });
    
        // 8. Create a sprite using the render texture
        const mapSprite = new PIXI.Sprite(renderTexture);
        
        // 9. Position the sprite in the world
        mapSprite.x = bounds.minX * Config.PixelsPerMeter;
        mapSprite.y = bounds.minY * Config.PixelsPerMeter;
        
        // 10. Add to container
        container.addChild(mapSprite);

        // The per-tile sprites were only needed to bake the render texture.
        // (children only: the shared wall Texture must stay alive)
        tempContainer.destroy({ children: true });

        return mapSprite;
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

    // @ts-ignore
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

        // Destroy the baked wall tilemap and its RenderTexture (GPU memory)
        if (this.tilemapSprite) {
            this.tilemapSprite.destroy({ texture: true, textureSource: true });
            this.tilemapSprite = null;
        }

        // Destroy the blocky debug edge lines (GPU geometry)
        if (this.blockyEdgeGraphics) {
            this.blockyEdgeGraphics.destroy();
            this.blockyEdgeGraphics = null;
        }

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

    getDimensions(): { width: number; height: number } {
        return this.dimensions;
    }
    
    getWidth(): number {
        return this.dimensions.width;
    }

    getHeight(): number {
        return this.dimensions.height;
    }

    getEdgesList(): Segment[] {
        return this.edgesList;
    }

    getLightCollision(): LightCollisionData {
        return this.lightCollision;
    }
    
    getPhysicsWorld(): planck.World {
        return this.physicsWorld;
    }
}
