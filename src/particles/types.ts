export type ParticleEffectType =
    | 'SentryTrail' | 'PlayerTrail' | 'Explosion' | 'TorchRadiance' | 'BlueFlame' | 'SwitchEffect' | 'EdgeImpact'
    // One-shot bursts (ParticleEffectManager.playBurst)
    | 'GateDissolve' | 'TorchBurst' | 'StalkerBurst' | 'StalkerHitBurst'
    // Sentry looks (#187, EntitiesConfig `SentryLooks`)
    | 'SentryShardEmbers' | 'SentryVoidMaw' | 'SentryNebula'
    // Neon vector looks
    | 'WatcherPulse' | 'MawSparks'
    // Stalker looks (`StalkerLooks`)
    | 'StalkerVoidMaw';
