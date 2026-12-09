import { describe, expect, it } from 'vitest';
import { isSteeringButton } from './MouseButtons';

describe('isSteeringButton (BUG-4: right-click must not leave steering on)', () => {
    it('only the primary button steers', () => {
        expect(isSteeringButton(0)).toBe(true);
        for (const other of [1, 2, 3, 4]) expect(isSteeringButton(other)).toBe(false);
    });
});
