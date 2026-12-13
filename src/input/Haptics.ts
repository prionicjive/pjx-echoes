// Gamepad haptics (#143, JUICE-17). Pure decisions, plus one thin call into the browser's `vibrationActuator`.
// Support (2026-12, caniuse / MDN): Chrome and Edge desktop, Chrome for Android 159+, Safari macOS 16.4+.
// Firefox (desktop and Android) and Safari on iOS / iPadOS expose no `vibrationActuator`: there it does nothing.

export type HapticEvent = 'pulse' | 'sting' | 'torch';

export interface RumbleEffect {
    /** ms */
    duration: number;
    /** 0..1, the low-frequency (left) motor */
    strongMagnitude: number;
    /** 0..1, the high-frequency (right) motor */
    weakMagnitude: number;
}

/** The slice of `GamepadHapticActuator` this uses (lib.dom's type differs between TS versions). */
interface RumbleActuator {
    playEffect(type: 'dual-rumble', params: RumbleEffect & { startDelay?: number }): Promise<unknown>;
}

/** The pad's dual-rumble actuator, or null where the browser exposes none (feature detection). */
export function rumbleActuator(pad: unknown): RumbleActuator | null {
    const actuator = (pad as { vibrationActuator?: unknown } | null)?.vibrationActuator as Partial<RumbleActuator> | null | undefined;
    return actuator && typeof actuator.playEffect === 'function' ? (actuator as RumbleActuator) : null;
}

/** Magnitudes clamped to 0..1 and a non-negative whole duration (`playEffect` rejects anything else). */
export function sanitizeRumble(effect: RumbleEffect): RumbleEffect {
    const unit = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
    return {
        duration: Number.isFinite(effect.duration) ? Math.max(0, Math.round(effect.duration)) : 0,
        strongMagnitude: unit(effect.strongMagnitude),
        weakMagnitude: unit(effect.weakMagnitude),
    };
}
