export const SpritesheetConfig = {
    path: '/assets/spritesheets/sprites.json',
    Textures: {
        player: 'player.png',
        /** The ascended orb (#207): scripts/ascendant-art.py */
        playerAscendant: 'player_ascendant.png',
        sentry: 'sentry.png',
        /** Sentry looks (#187): grey frames for tinting, drawn by scripts/sentry-art.py */
        sentryShard: 'sentry_shard.png',
        sentryVoid: 'sentry_void.png',
        /** Neon vector looks (Watcher, Maw): scripts/neon-art.py */
        watcherVector: 'watcher_vector.png',
        mawVector: 'maw_vector.png',
        gate: 'gate.png',
        switch: 'switch.png',
        torch: 'torch.png',
        exit: 'exit.png',
        /** Entity polish (#200): grey frames for tinting, scripts/entity-art.py */
        exitPortal: 'exit_portal.png',
        gateLattice: 'gate_lattice.png',
        switchCore: 'switch_core.png',
        torchLantern: 'torch_lantern.png',
        Particles: {
            ring: 'particles/ring.png',
            ringSoft: 'particles/ring_soft.png',
            circle: 'particles/circle.png',
            circleSoft: 'particles/circle_soft.png',
            /** 32 px soft circle (#149): for particles drawn at 32 px or less, so the GPU never minifies the 256 px frame */
            circleSoftSmall: 'particles/circle_soft_small.png',
            /** 64 px torn smoke puff (#187 Sentry looks) */
            wisp: 'particles/wisp.png',
            /** Neon vector line streak and thin ring (scripts/neon-art.py) */
            neonSpark: 'particles/neon_spark.png',
            neonRing: 'particles/neon_ring.png'
        }
    }
} as const;
