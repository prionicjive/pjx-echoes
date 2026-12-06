export type ParticleEffectType =
    | 'SentryTrail' | 'PlayerTrail' | 'Explosion' | 'TorchRadiance' | 'BlueFlame' | 'SwitchEffect' | 'EdgeImpact'
    // One-shot bursts (ParticleEffectManager.playBurst)
    | 'GateDissolve' | 'TorchBurst' | 'AntiBurst' | 'StalkerBurst';
