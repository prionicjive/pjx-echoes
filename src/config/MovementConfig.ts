export const MovementConfig = {
    Gesture: {
        swipeReleaseWindowInMs: 120,
        minSwipeDistance: 100,
        swipeSpeedPixelsPerSecondThreshold: 750,
        // Flick speed curve (`flickSpeedMetersPerSecond`): finger m/s ^ 0.95 / 10 ^ maxSpeedScaleExponent. 0.85 (was 1.1
        // until #253, when a 1000 px/s flick at masked zoom 1.8 gave 2.3 m/s, a third of a drag) gives ~4 m/s there,
        // ~2 m/s for a light flick, and a hard one (2000 px/s) reaches the `maxSpeed` cap.
        swipeSpeedScaleExponent: 0.95,
        maxSpeedScaleExponent: 0.85,
        maxSpeedMetersPerSecond: 10.00,
        /**
         * A short touch is read as one flick from its whole start-to-lift vector (`GestureRecognizer.detectFlick`,
         * #253): the general direction and speed, not wherever the finger last was. A longer touch is a drag (the ball
         * goes to the finger) and its release keeps the `swipeReleaseWindowInMs` reading above.
         */
        Flick: {
            maxDurationMs: 250,
            minDistancePx: 30, // Above tapMaxDistancePx: a tap is never a flick
            minSpeedPixelsPerSecond: 300,
        },
        doubleTapMaxIntervalMs: 300,
        tapMaxDistancePx: 15, // Max start→end travel for a touch to count as a tap
    },
    Gamepad: {
        stickDeadzone: 0.15,
        // Releasing a thumbstick lets it spring through center and briefly read the opposite direction.
        // Player re-aims velocity at any non-zero stick direction, so that blip would reverse the ball.
        SnapBack: {
            enabled: true,
            windowMs: 110,               // How long after a rapid release opposite readings are suppressed
            releaseDropPerSecond: 8,     // Raw magnitude drop rate (units/sec) that counts as a release
            maxMagnitude: 0.65,          // Opposite readings at/above this are an intentional throw (never suppressed)
            minReversalAngleDeg: 100,    // Angle from the last stick direction that counts as "opposite"
        },
    },
    maxSpeed: 7.00,
    pointerReleaseStopDistance: 0.15, // Meters: releasing the pointer this close to the player stops them
    pointerStopRestPx: 2, // Screen px per input frame: a held pointer moving more than this over the orb is passing, so the ball coasts (pointerAtRest)
    forceFactorPerSecond: 300.00, // Steering force tuned at 60 Hz: applied as forceFactorPerSecond / 60 N every frame (movementForce)
    instantlyChangeDirection: true, // Change the linear velocity to whatever the pointer direction is
    /** Gamepad Thrust: after A is released, how fast the stick turns the coasting momentum (degrees per second). */
    thrustCoastTurnDegPerSecond: 360,
    /** `?debug` Turn weighty (v0.7.0 playtest A/B): how fast steering turns the velocity, degrees per second (a U-turn in about 0.6 s), instead of snapping. */
    weightyTurnDegPerSecond: 300,
};
