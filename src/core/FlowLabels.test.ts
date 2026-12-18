import { describe, it, expect } from 'vitest';
import { Config } from '../config/Config';
import { transitionCard, caveDebugLine, restartCard } from './FlowLabels';

const rooms = Config.Tutorial.rooms;

describe('transitionCard', () => {
    it('next depth: the depth title over the positive aphorism', () => {
        expect(transitionCard({ kind: 'depth', handoff: false }, 4, 'Q')).toEqual({ title: `${Config.Transition.depthLabel} 4`, subtitle: 'Q' });
    });

    it('tutorial hand-off: depth title with the hand-off subtitle', () => {
        expect(transitionCard({ kind: 'depth', handoff: true }, 1, 'Q')).toEqual({
            title: `${Config.Transition.depthLabel} 1`,
            subtitle: Config.Tutorial.handoffSubtitle,
        });
    });

    it('next tutorial room: "label n / total" with that room\'s subtitle', () => {
        rooms.forEach((room, index) => {
            expect(transitionCard({ kind: 'tutorial', index }, 2, 'Q')).toEqual({
                title: `${Config.Tutorial.label} ${index + 1} / ${rooms.length}`,
                subtitle: room.subtitle ?? 'Q',
            });
        });
    });
});

describe('restartCard', () => {
    it('a procedural cave: the quote over its depth, no title', () => {
        expect(restartCard({ kind: 'depth', handoff: false }, 4, 'Q')).toEqual({
            title: '',
            quote: 'Q',
            subtitle: `${Config.Transition.depthLabel} 4`,
        });
    });

    it('a tutorial room: the quote over "label n / total", for every room', () => {
        rooms.forEach((_, index) => {
            expect(restartCard({ kind: 'tutorial', index }, 9, 'Q')).toEqual({
                title: '',
                quote: 'Q',
                subtitle: `${Config.Tutorial.label} ${index + 1} / ${rooms.length}`,
            });
        });
    });
});

describe('caveDebugLine', () => {
    it('tutorial room without a summary', () => {
        expect(caveDebugLine(null, { index: 1, total: 3 }, 5)).toBe('Tutorial 2/3 (next depth 5)');
    });

    it('no summary and no tutorial', () => {
        expect(caveDebugLine(null, null, 1)).toBe('Cave: n/a');
    });

    it('procedural cave summary', () => {
        const summary = {
            depth: 3, width: 60, height: 40, percentOpen: 0.45, numExits: 2,
            torches: 5, sentries: 4, stalkers: 1, totalLights: 14,
        };
        expect(caveDebugLine(summary, null, 3))
            .toBe('Depth 3 | Cave 60x40 | open 0.45 | exits 2 | T5 S4 K1 | lights 14');
    });
});
