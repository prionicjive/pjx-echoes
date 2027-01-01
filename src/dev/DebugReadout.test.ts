import { describe, expect, it } from 'vitest';
import { copyHeaderLines, debugStateLines, groupThousands, togglesLine, type DebugStateSample, type OverlayToggleState } from './DebugReadout';

const STATE: DebugStateSample = {
    seed: 'abc123def456ghi789',
    caveLine: 'Depth 6 | Cave 120x80',
    player: { x: 330.7, y: 161.2, vx: 2.345, vy: -0.06, light: 5.37, stings: 1 },
    camera: { x: -812.4, y: -300.9 },
    skinName: 'Ember',
    masked: false,
    audioLine: 'Audio: ON (M) | Music: playing',
    stalkerStrategy: 'senses',
    stalkers: [{ mode: 'hunt', hp: 3 }, { mode: 'idle', hp: 1 }],
    segsPerLightAvg: 34.25,
    segsPerLightMax: 120,
    raySegmentTests: 1234567,
    reusedPolygons: 3,
    lightmapRebuilds: 4321,
    motes: null,
};

const TOGGLES: OverlayToggleState = {
    bloomOn: true, crtOn: true, bloomHalf: true, lightsOn: true, hiddenLayer: 'all',
    wallRim: false, collisions: false, wireframe: false, mapReveal: true, stalkerAlwaysKnows: false, stalkerOldSpeed: false, mouseHoverSteer: false, mouseNoSnap: false, glowStrokes: false, motes: false, moteWaves: 'soft push', masked: false,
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
            'player px 330,161  tile 20,10  vel 2.3,-0.1 m/s  light 5.4 m  stung 1',
            'camera -813,-301  skin Ember  masked off',
            'Audio: ON (M) | Music: playing',
            'stalkers 2 (senses): hunt 3hp, idle 1hp',
            'segs/light avg 34.3 max 120  ray×seg 1,234,567/frame  kept 3  rebuilds 4,321',
        ]);
    });

    it('shows no Stalker list when the cave has none', () => {
        expect(debugStateLines({ ...STATE, stalkers: [], stalkerStrategy: 'alwaysKnows' })[5]).toBe('stalkers 0 (alwaysKnows)');
    });

    it('counts the collected motes once they are switched on', () => {
        expect(debugStateLines({ ...STATE, motes: { collected: 1234, total: 35960 } }).at(-1)).toBe('motes 1,234 of 35,960 collected (3.4%)');
    });

    it('survives a missing player and seed (between levels)', () => {
        const lines = debugStateLines({ ...STATE, player: null, seed: '', masked: true });
        expect(lines[0]).toBe('seed n/a');
        expect(lines[2]).toBe('player n/a');
        expect(lines[3]).toContain('masked on');
    });
});

describe('togglesLine', () => {
    it('is the unmodified game by default', () => {
        expect(togglesLine(TOGGLES)).toBe(
            'toggles bloom on half  crt on  lights on  layer all | rim off  collisions off  wireframe off  reveal on  stalker senses new speed  masked off  hover off  snap on  glow mesh  motes off  waves soft push',
        );
    });

    it('records every changed switch', () => {
        const line = togglesLine({
            bloomOn: false, crtOn: false, bloomHalf: false, lightsOn: false, hiddenLayer: 'walls',
            wallRim: true, collisions: true, wireframe: true, mapReveal: false, stalkerAlwaysKnows: true, stalkerOldSpeed: true, mouseHoverSteer: true, mouseNoSnap: true, glowStrokes: true, motes: true, moteWaves: 'strong swirl', masked: true,
        });
        expect(line).toBe(
            'toggles bloom off full  crt off  lights off  layer -walls | rim on  collisions on  wireframe on  reveal off  stalker always old speed  masked on  hover on  snap off  glow strokes  motes on  waves strong swirl',
        );
    });
});

describe('copyHeaderLines', () => {
    const device = { width: 810, height: 954, dpr: 2, userAgent: 'Mozilla/5.0 (iPad)' };

    it('starts with the build, then the device', () => {
        expect(copyHeaderLines({ buildId: 'f134464 fix/some-branch (preview)', ...device })).toEqual([
            'commit f134464 fix/some-branch (preview)',
            'debug 810x954 dpr 2 | Mozilla/5.0 (iPad)',
        ]);
    });

    it('says unknown rather than printing an empty build', () => {
        expect(copyHeaderLines({ buildId: '  ', ...device })[0]).toBe('commit unknown');
    });
});
