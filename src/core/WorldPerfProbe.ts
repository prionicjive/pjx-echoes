import type { PerfOverlay, PerfSample } from '../dev/PerfOverlay.ts';
import type { LidarManager } from '../lidar/LidarManager.ts';
import type { ParticleEffectManager } from '../particles/ParticleEffectManager.ts';
import type { CameraManager } from './CameraManager.ts';
import type { DebugFlags } from './DebugFlags.ts';
import type { LightRenderPipeline } from './LightRenderPipeline.ts';
import type { StageLayers } from './StageLayers.ts';

/** The live game objects the `?perf` overlay's counters are read from. */
export interface WorldPerfSources {
    perf: PerfOverlay;
    stage: StageLayers;
    lightPipeline: LightRenderPipeline;
    lidar: LidarManager;
    camera: CameraManager;
    particles: ParticleEffectManager;
    practice: { index: number; total: number } | null;
    depth: number;
    seed: string;
    debug: DebugFlags;
}

/** Low-rate counters for the `?perf` overlay (4 Hz): reads live objects, never per-frame work. */
export function sampleWorldPerf(s: WorldPerfSources): PerfSample {
    const lights = s.lightPipeline.getLightUpdateStats();
    const lidar = s.lidar.getDebugCounts();
    const particles = s.particles.getParticleCounts();
    const effects = s.particles.getDebugCounts();
    const viewport = s.stage.viewport();
    return {
        lightsTotal: lights.activeLightCount,
        lightsCulled: lights.culledLightCount,
        lightsDrawn: s.perf.lightsOn ? s.lightPipeline.getDrawnLightCount() : 0,
        glowSegments: lidar.glowSegments,
        glowPoints: lidar.glowPoints,
        particlesAlive: particles.alive,
        particlesCapacity: particles.capacity,
        effectsActive: effects.active,
        effectsPooled: effects.pooled,
        entities: s.stage.entityCount(),
        zoom: s.camera.getScale(),
        viewWidth: viewport.width,
        viewHeight: viewport.height,
        levelLabel: `${s.practice ? `practice ${s.practice.index + 1}` : `depth ${s.depth}`} ${s.seed.slice(0, 12)}`,
        debugTextOn: s.debug.showDebugText,
    };
}
