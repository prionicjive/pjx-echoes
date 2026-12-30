import type { DebugOverlay, DebugSample } from '../dev/DebugOverlay.ts';
import type { LidarManager } from '../lidar/LidarManager.ts';
import type { ParticleEffectManager } from '../particles/ParticleEffectManager.ts';
import type { Player } from '../entities/Player.ts';
import type { CameraManager } from './CameraManager.ts';
import type { LightRenderPipeline } from './LightRenderPipeline.ts';
import type { StageLayers } from './StageLayers.ts';

/** The live game objects the `?debug` overlay's counters and state block are read from. */
export interface WorldDebugSources {
    overlay: DebugOverlay;
    stage: StageLayers;
    lightPipeline: LightRenderPipeline;
    lidar: LidarManager;
    /** Live Sentry Echoes pings. */
    echoPings: number;
    /** Wall chunks hidden last frame, of all in the cave (#151). */
    walls: { culled: number; total: number };
    camera: CameraManager;
    particles: ParticleEffectManager;
    tutorial: { index: number; total: number } | null;
    depth: number;
    seed: string;
    /** Null between a level's detach and the next attach. */
    player: Player | null;
    /** `FlowLabels.caveDebugLine` for the active cave. */
    caveLine: string;
    skinName: string;
    masked: boolean;
    audioLine: string;
    stalkerStrategy: string;
    /** Each live Stalker's mode and hits left (allocated at 4 Hz, `?debug` only). */
    stalkers: readonly { mode: string; hp: number }[];
    motes: { collected: number; total: number } | null;
}

/** Player sprite position (its center: sprites are center-anchored, world px), body velocity (m/s) and light (meters), or null before the body exists. */
function playerState(player: Player | null): DebugSample['state']['player'] {
    const sprite = player?.sprite;
    if (!player || !sprite) return null;
    const v = player.body?.getLinearVelocity();
    return { x: sprite.x, y: sprite.y, vx: v?.x ?? 0, vy: v?.y ?? 0, light: player.lightHealth(), stings: player.stingsTaken() };
}

/** Low-rate counters for the `?debug` overlay (4 Hz): reads live objects, never per-frame work. */
export function sampleWorldDebug(s: WorldDebugSources): DebugSample {
    const lights = s.lightPipeline.getLightUpdateStats();
    const lidar = s.lidar.getDebugCounts();
    const particles = s.particles.getParticleCounts();
    const effects = s.particles.getDebugCounts();
    const viewport = s.stage.viewport();
    const world = s.stage.worldContainer;
    return {
        lightsTotal: lights.activeLightCount,
        lightsCulled: lights.culledLightCount,
        lightsDrawn: s.overlay.lightsOn ? s.lightPipeline.getDrawnLightCount() : 0,
        glowSegments: lidar.glowSegments,
        glowPoints: lidar.glowPoints,
        echoPings: s.echoPings,
        particlesAlive: particles.alive,
        particlesCapacity: particles.capacity,
        effectsCulled: s.particles.culledLastFrame,
        wallsCulled: s.walls.culled,
        wallChunks: s.walls.total,
        effectsActive: effects.active,
        effectsPooled: effects.pooled,
        entities: s.stage.entityCount(),
        zoom: s.camera.getScale(),
        viewWidth: viewport.width,
        viewHeight: viewport.height,
        levelLabel: `${s.tutorial ? `tutorial ${s.tutorial.index + 1}` : `depth ${s.depth}`} ${s.seed.slice(0, 12)}`,
        state: {
            seed: s.seed,
            caveLine: s.caveLine,
            player: playerState(s.player),
            camera: { x: world.x, y: world.y },
            skinName: s.skinName,
            masked: s.masked,
            lightmapRebuilds: s.lightPipeline.getChildRebuildCount(),
            audioLine: s.audioLine,
            stalkerStrategy: s.stalkerStrategy,
            stalkers: s.stalkers,
            motes: s.motes,
            segsPerLightAvg: lights.avgSegmentsPerLight,
            segsPerLightMax: lights.maxSegmentsPerLight,
            raySegmentTests: lights.totalRaySegmentTests,
            reusedPolygons: lights.reusedPolygonCount,
        },
    };
}
