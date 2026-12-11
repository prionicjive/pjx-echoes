/** Every particle effect the game plays by name; each has a file `src/config/particles/<Name>.json` (#192). */
export const PARTICLE_EFFECT_TYPES = [
    'SentryTrail', 'PlayerTrail', 'Explosion', 'TorchRadiance', 'BlueFlame', 'SwitchEffect', 'EdgeImpact',
    // One-shot bursts (ParticleEffectManager.playBurst)
    'GateDissolve', 'TorchBurst', 'StalkerBurst', 'StalkerHitBurst',
    // Micro-life (#154): Sentry pickup implosion, wall-bump sparks, contour glints; dust loops for the whole cave
    'SentryImplosion', 'BumpSparks', 'ContourGlint', 'DustMotes',
    // Sentry looks (#187, EntitiesConfig `SentryLooks`)
    'SentryShardEmbers', 'SentryVoidMaw', 'SentryNebula',
    // Neon vector looks
    'WatcherPulse', 'MawSparks',
    // Stalker looks (`StalkerLooks`)
    'StalkerVoidMaw',
] as const;

export type ParticleEffectType = (typeof PARTICLE_EFFECT_TYPES)[number];
