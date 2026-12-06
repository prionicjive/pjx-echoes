export const PhysicsConfig = {
    Collision: {
        categoryPlayer: 0x0001, // Bitmasks for Planck.js collision filtering
        categoryEdge: 0x0002,
        categoryGate: 0x0004,
        categorySwitch: 0x0008,
        categoryExit: 0x0010,
        categoryAnti: 0x0020,
        categoryTorch: 0x0040,
        categorySentry: 0x0080,
        categoryStalker: 0x0100,
    },
    /**
     * Fixed physics timestep (T14, `FixedStepClock`). `hz` is the movement tuning's reference rate
     * (`MOVEMENT_REFERENCE_HZ`), so the 60 Hz feel is exact. `maxSubSteps` x step stays within the ticker's
     * 100 ms frame cap; longer hitches drop whole steps. Frame times within `snapMs` of a whole number of steps
     * snap to it (rAF jitter at 60 Hz).
     */
    Step: {
        hz: 60,
        maxSubSteps: 5,
        snapMs: 0.5,
    },
    Player: {
        linearDamping: 0.35,    // How quickly the player slows down
    },
    Edge: {
        restitution: 0.15,
    },
    Gate: {
        restitution: 0.15,
    }
} as const;
