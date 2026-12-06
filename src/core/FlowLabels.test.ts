import { describe, it, expect } from 'vitest';
import { Config } from '../config/Config';
import { transitionCard, caveDebugLine, restartCard } from './FlowLabels';

const rooms = Config.Practice.rooms;

describe('transitionCard', () => {
    it('next depth: just the depth title', () => {
        expect(transitionCard({ kind: 'depth', handoff: false }, 4)).toEqual({ title: `${Config.Transition.depthLabel} 4` });
    });

    it('practice hand-off: depth title with the hand-off subtitle', () => {
        expect(transitionCard({ kind: 'depth', handoff: true }, 1)).toEqual({
            title: `${Config.Transition.depthLabel} 1`,
            subtitle: Config.Practice.handoffSubtitle,
        });
    });

    it('next practice room: "label n / total" with that room\'s subtitle', () => {
        rooms.forEach((room, index) => {
            expect(transitionCard({ kind: 'practice', index }, 2)).toEqual({
                title: `${Config.Practice.label} ${index + 1} / ${rooms.length}`,
                subtitle: room.subtitle,
            });
        });
    });
});

describe('restartCard', () => {
    it('a procedural cave: the death title over its depth', () => {
        expect(restartCard({ kind: 'depth', handoff: false }, 4)).toEqual({
            title: Config.Transition.death.title,
            subtitle: `${Config.Transition.depthLabel} 4`,
        });
    });

    it('a practice room: the death title over "label n / total", for every room', () => {
        rooms.forEach((_, index) => {
            expect(restartCard({ kind: 'practice', index }, 9)).toEqual({
                title: Config.Transition.death.title,
                subtitle: `${Config.Practice.label} ${index + 1} / ${rooms.length}`,
            });
        });
    });
});

describe('caveDebugLine', () => {
    it('practice room without a summary', () => {
        expect(caveDebugLine(null, { index: 1, total: 3 }, 5)).toBe('Practice 2/3 (next depth 5)');
    });

    it('no summary and no practice', () => {
        expect(caveDebugLine(null, null, 1)).toBe('Cave: n/a');
    });

    it('procedural cave summary', () => {
        const summary = {
            depth: 3, width: 60, height: 40, percentOpen: 0.45, numExits: 2,
            torches: 5, antis: 3, sentries: 4, sentryTarget: 3, stalkers: 1, totalLights: 17,
        };
        expect(caveDebugLine(summary, null, 3))
            .toBe('Depth 3 | Cave 60x40 | open 0.45 | exits 2 | T5 A3 S4 K1 | reveal 3 | lights 17');
    });
});
