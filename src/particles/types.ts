/** Every particle effect the game plays by name; each has a file `src/config/particles/<Name>.json` (#192). */
export const PARTICLE_EFFECT_TYPES = [
    'SentryTrail', 'PlayerTrail', 'Explosion', 'TorchRadiance', 'BlueFlame', 'SwitchEffect', 'EdgeImpact',
    // One-shot bursts (ParticleEffectManager.playBurst)
    'GateDissolve', 'TorchBurst', 'StalkerBurst', 'StalkerHitBurst',
    // Stalker hit and death (#184): sparks away from the pulse, the death's shards and embers
    'StalkerHitSparks', 'StalkerShards', 'StalkerEmbers',
    // Micro-life (#154): Sentry pickup implosion, wall-bump sparks; dust loops for the whole cave
    'SentryImplosion', 'BumpSparks', 'DustMotes',
    // Sentry looks (#187, EntitiesConfig `SentryLooks`)
    'SentryShardEmbers', 'SentryVoidMaw', 'SentryNebula',
    // Neon vector looks
    'WatcherPulse', 'MawSparks',
    // Stalker looks (`StalkerLooks`)
    'StalkerVoidMaw',
    // Ascendant look (#207, `AscendantConfig`): its trail and motes, and the ascension's two bursts
    'AscendantTrail', 'AscendantMotes', 'AscendantBurst', 'AscendantRing',
    // Entity polish (#200): gate opening flare, the exit's idle motes and its arrival bursts
    'GateFlash', 'ExitMotes', 'ExitRing', 'ExitBurst',
] as const;

export type ParticleEffectType = (typeof PARTICLE_EFFECT_TYPES)[number];
