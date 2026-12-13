import { describe, expect, it } from 'vitest';
import { bandForDepth, tintForBand } from './DepthTint';

const BANDS = [
    { fromDepth: 1, red: 1, green: 1 },
    { fromDepth: 4, red: 0.5, green: 0.75 },
];

describe('bandForDepth', () => {
    it('picks the last band that has started; none in practice', () => {
        expect(bandForDepth(null, BANDS)).toBeNull();
        expect(bandForDepth(1, BANDS)).toBe(BANDS[0]);
        expect(bandForDepth(3, BANDS)).toBe(BANDS[0]);
        expect(bandForDepth(4, BANDS)).toBe(BANDS[1]);
        expect(bandForDepth(40, BANDS)).toBe(BANDS[1]);
        expect(bandForDepth(0, BANDS)).toBeNull();
    });
});

describe('tintForBand', () => {
    it('leaves the colour alone without a band or in an identity band', () => {
        expect(tintForBand(0x55aaff, null)).toBe(0x55aaff);
        expect(tintForBand(0x55aaff, BANDS[0])).toBe(0x55aaff);
    });

    it('scales red and green, never blue', () => {
        expect(tintForBand(0x804020, BANDS[1])).toBe(0x403020);
    });

    it('never touches a full 0xff channel', () => {
        expect(tintForBand(0xff80ff, BANDS[1])).toBe(0xff60ff);
        expect(tintForBand(0x80ffff, BANDS[1])).toBe(0x40ffff);
    });
});
