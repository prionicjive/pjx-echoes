export const SpritesheetConfig = {
    path: '/assets/spritesheets/sprites.json',
    Textures: {
        player: 'player.png',
        sentry: 'sentry.png',
        /** Sentry looks (#187): grey frames for tinting, drawn by scripts/sentry-art.py */
        sentryShard: 'sentry_shard.png',
        sentryVoid: 'sentry_void.png',
        /** Void Stalker look: grey frame for tinting, drawn by scripts/stalker-art.py */
        stalkerVoid: 'stalker_void.png',
        gate: 'gate.png',
        switch: 'switch.png',
        torch: 'torch.png',
        exit: 'exit.png',
        Particles: {
            ring: 'particles/ring.png',
            ringSoft: 'particles/ring_soft.png',
            circle: 'particles/circle.png',
            circleSoft: 'particles/circle_soft.png',
            /** 32 px soft circle (#149): for particles drawn at 32 px or less, so the GPU never minifies the 256 px frame */
            circleSoftSmall: 'particles/circle_soft_small.png',
            /** 64 px torn smoke puff (#187 Sentry looks) */
            wisp: 'particles/wisp.png'
        }
    }
} as const;
