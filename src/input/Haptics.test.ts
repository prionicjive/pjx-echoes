import { describe, expect, it } from 'vitest';
import { rumbleActuator, sanitizeRumble } from './Haptics';

describe('rumbleActuator', () => {
    it('finds a dual-rumble actuator only where the pad exposes one', () => {
        const actuator = { playEffect: () => Promise.resolve('complete') };
        expect(rumbleActuator({ vibrationActuator: actuator })).toBe(actuator);
        expect(rumbleActuator({ vibrationActuator: null })).toBeNull();
        expect(rumbleActuator({})).toBeNull();
        expect(rumbleActuator({ vibrationActuator: {} })).toBeNull();
        expect(rumbleActuator(null)).toBeNull();
    });
});

describe('sanitizeRumble', () => {
    it('clamps magnitudes to 0..1 and rounds the duration', () => {
        expect(sanitizeRumble({ duration: 60.4, strongMagnitude: 2, weakMagnitude: -1 }))
            .toEqual({ duration: 60, strongMagnitude: 1, weakMagnitude: 0 });
        expect(sanitizeRumble({ duration: NaN, strongMagnitude: NaN, weakMagnitude: 0.5 }))
            .toEqual({ duration: 0, strongMagnitude: 0, weakMagnitude: 0.5 });
    });
});
