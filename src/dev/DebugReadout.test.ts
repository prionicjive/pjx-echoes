import { describe, expect, it } from 'vitest';
import { debugStateLines, groupThousands, togglesLine, type DebugStateSample, type OverlayToggleState } from './DebugReadout';

const STATE: DebugStateSample = {
    seed: 'abc123def456ghi789',
    caveLine: 'Depth 6 | Cave 120x80',
    player: { x: 330.7, y: 161.2, vx: 2.345, vy: -0.06 },
    camera: { x: -812.4, y: -300.9 },
    skinName: 'Ember',
    hardcore: false,
    audioLine: 'Audio: ON (M) | Music: playing',
    segsPerLightAvg: 34.25,
    segsPerLightMax: 120,
    raySegmentTests: 1234567,
};

const TOGGLES: OverlayToggleState = {
    bloomOn: true, crtOn: true, bloomHalf: true, lightsOn: true, lightmapScale: 1, hiddenLayer: 'all',
    wallRim: false, collisions: false, wireframe: false, mapReveal: true, hardcore: false,
};

describe('groupThousands', () => {
    it.each([[0, '0'], [999, '999'], [1000, '1,000'], [1234567, '1,234,567'], [999.6, '1,000']])('%d -> %s', (n, out) => {
        expect(groupThousands(n)).toBe(out);
    });
});

describe('debugStateLines', () => {
    it('shows the old debug text stats, seed in full, tile from PixelsPerMeter (16)', () => {
        expect(debugStateLines(STATE)).toEqual([
            'seed abc123def456ghi789',
            'Depth 6 | Cave 120x80',
            'player px 330,161  tile 20,10  vel 2.3,-0.1 m/s',
            'camera -813,-301  skin Ember  hardcore off',
            'Audio: ON (M) | Music: playing',
            'segs/light avg 34.3 max 120  ray×seg 1,234,567/frame',
        ]);
    });

    it('survives a missing player and seed (between levels)', () => {
        const lines = debugStateLines({ ...STATE, player: null, seed: '', hardcore: true });
        expect(lines[0]).toBe('seed n/a');
        expect(lines[2]).toBe('player n/a');
        expect(lines[3]).toContain('hardcore on');
    });
});

describe('togglesLine', () => {
    it('is the unmodified game by default', () => {
        expect(togglesLine(TOGGLES)).toBe(
            'toggles bloom on half  crt on  lights on  lightmap 1.00x  layer all | rim off  collisions off  wireframe off  reveal on  hardcore off',
        );
    });

    it('records every changed switch', () => {
        const line = togglesLine({
            bloomOn: false, crtOn: false, bloomHalf: false, lightsOn: false, lightmapScale: 0.5, hiddenLayer: 'walls',
            wallRim: true, collisions: true, wireframe: true, mapReveal: false, hardcore: true,
        });
        expect(line).toBe(
            'toggles bloom off full  crt off  lights off  lightmap 0.50x  layer -walls | rim on  collisions on  wireframe on  reveal off  hardcore on',
        );
    });
});
