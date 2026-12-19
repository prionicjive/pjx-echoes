import { describe, expect, it } from 'vitest';
import { ActionBindings } from './ActionMapping';
import { padFamilyOf, pulsePromptText } from './InputPrompts';

const copy = { keyboard: 'Press Space to pulse', touch: 'Double-tap to pulse', pad: 'Press {button} to pulse' };

describe('padFamilyOf', () => {
    it.each([
        ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'xbox'],
        ['DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'playstation'],
        ['054c-09cc-Wireless Controller', 'playstation'],
        ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)', 'playstation'],
        ['Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)', 'nintendo'],
        ['Some generic pad', 'xbox'],
    ])('%s -> %s', (id, family) => {
        expect(padFamilyOf(id)).toBe(family);
    });
});

describe('pulsePromptText', () => {
    it('names the control of the device in use', () => {
        expect(pulsePromptText(copy, 'keyboard', 'xbox', false)).toBe('Press Space to pulse');
        expect(pulsePromptText(copy, 'touch', 'xbox', false)).toBe('Double-tap to pulse');
        expect(pulsePromptText(copy, 'pad', 'xbox', false)).toBe('Press A to pulse');
        expect(pulsePromptText(copy, 'pad', 'playstation', false)).toBe('Press ✕ to pulse');
        expect(pulsePromptText(copy, 'pad', 'nintendo', false)).toBe('Press B to pulse');
    });
    it('the thrust scheme names the bumper (its bottom face button thrusts)', () => {
        expect(pulsePromptText(copy, 'pad', 'xbox', true)).toBe('Press RB to pulse');
        expect(pulsePromptText(copy, 'pad', 'playstation', true)).toBe('Press R1 to pulse');
    });
    it('matches the bindings it names: Space; pad buttons 0 (bottom face) and 5 (right bumper)', () => {
        expect(ActionBindings.fireLidar.keys).toContain(' ');
        expect(ActionBindings.fireLidar.gamepadButtons).toContain(0);
        expect(ActionBindings.fireLidarThrust.gamepadButtons).toContain(5);
        expect(ActionBindings.fireLidarThrust.gamepadButtons).not.toContain(0);
    });
});
