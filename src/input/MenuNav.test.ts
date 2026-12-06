import { describe, expect, it } from 'vitest';
import { decideIntroAction, intentForKey, moveFocus, tabStep, type MenuKeyEvent, type Rect } from './MenuNav';

const CARD_W = 160, CARD_H = 120, GAP = 12;

/** A row of `count` cards centred in a 1200px-wide viewport, top edge at `y`. */
function cardRow(count: number, y: number): Rect[] {
    const total = count * CARD_W + (count - 1) * GAP;
    const x0 = (1200 - total) / 2;
    return Array.from({ length: count }, (_, i) => ({ x: x0 + i * (CARD_W + GAP), y, w: CARD_W, h: CARD_H }));
}

const PLAY: Rect = { x: 500, y: 300, w: 240, h: 56 };
const SECONDARY: Rect = { x: 756, y: 300, w: 176, h: 48 };
const MUTE: Rect = { x: 1140, y: 12, w: 48, h: 48 };

/** Wide screen: Play, Practice, 5 cards in one row, Mute fixed top-right (same order as the DOM). */
const WIDE = [PLAY, SECONDARY, ...cardRow(5, 400), MUTE];
const [iPlay, iSecondary, iCard0, iCard1, iCard2, , iCard4, iMute] = [0, 1, 2, 3, 4, 5, 6, 7];

describe('moveFocus: one row of cards', () => {
    it('Left/Right walk the row and stop at its ends (no wrap)', () => {
        expect(moveFocus(WIDE, iCard1, 'right')).toBe(iCard2);
        expect(moveFocus(WIDE, iCard1, 'left')).toBe(iCard0);
        expect(moveFocus(WIDE, iCard4, 'right')).toBeNull();
        expect(moveFocus(WIDE, iCard0, 'left')).toBeNull();
    });
    it('Play and Practice are a row of their own', () => {
        expect(moveFocus(WIDE, iPlay, 'right')).toBe(iSecondary);
        expect(moveFocus(WIDE, iSecondary, 'left')).toBe(iPlay);
        expect(moveFocus(WIDE, iSecondary, 'right')).toBeNull();
    });
    it('Down from Play lands on the card underneath; Up returns', () => {
        expect(moveFocus(WIDE, iPlay, 'down')).toBe(iCard2);
        expect(moveFocus(WIDE, iCard2, 'up')).toBe(iPlay);
    });
    it('Up from a card with nothing above it falls back to the nearest control', () => {
        expect(moveFocus(WIDE, iCard0, 'up')).toBe(iPlay);
        expect(moveFocus(WIDE, iCard4, 'up')).toBe(iSecondary);
    });
    it('Mute is reachable from Play (Up) and leaves back down to the nearest card', () => {
        expect(moveFocus(WIDE, iPlay, 'up')).toBe(iMute);
        expect(moveFocus(WIDE, iMute, 'down')).toBe(iCard4);
    });
    it('Left/Right never leave the row, so Mute has no horizontal neighbours', () => {
        expect(moveFocus(WIDE, iMute, 'left')).toBeNull();
        expect(moveFocus(WIDE, iMute, 'right')).toBeNull();
        expect(moveFocus(WIDE, iPlay, 'left')).toBeNull();
    });
    it('Down from the last row is a no-op', () => {
        expect(moveFocus(WIDE, iCard2, 'down')).toBeNull();
    });
});

describe('moveFocus: wrapped card layouts', () => {
    it('3 + 2: Down/Up pick the overlapping card in the next row; row ends do not wrap', () => {
        const rects = [PLAY, ...cardRow(3, 400), ...cardRow(2, 532)];
        const [row1a, row1b, row1c, row2a, row2b] = [1, 2, 3, 4, 5];
        expect(moveFocus(rects, row1a, 'down')).toBe(row2a);
        expect(moveFocus(rects, row1c, 'down')).toBe(row2b);
        // The centred second row straddles two cards of the first: either neighbour is a sensible answer
        expect([row1a, row1b]).toContain(moveFocus(rects, row2a, 'up'));
        expect([row1b, row1c]).toContain(moveFocus(rects, row2b, 'up'));
        expect([row2a, row2b]).toContain(moveFocus(rects, row1b, 'down'));
        expect(moveFocus(rects, row1c, 'right')).toBeNull();
        expect(moveFocus(rects, row2b, 'right')).toBeNull();
        expect(moveFocus(rects, row2a, 'left')).toBeNull();
    });
    it('2 + 2 + 1: the lone last card is reachable from both cards above it', () => {
        const rects = [...cardRow(2, 400), ...cardRow(2, 532), ...cardRow(1, 664)];
        const last = 4;
        expect(moveFocus(rects, 2, 'down')).toBe(last);
        expect(moveFocus(rects, 3, 'down')).toBe(last);
        expect([2, 3]).toContain(moveFocus(rects, last, 'up'));
    });
});

describe('moveFocus: robustness', () => {
    it('a hover-lifted neighbour in the same row is not "above"', () => {
        const row = cardRow(3, 400);
        row[1] = { ...row[1], y: row[1].y - 2 }; // :hover translateY(-2px)
        expect(moveFocus(row, 0, 'up')).toBeNull();
        expect(moveFocus(row, 2, 'down')).toBeNull();
        expect(moveFocus(row, 0, 'right')).toBe(1);
    });
    it('a missing or only element has nowhere to go', () => {
        expect(moveFocus([PLAY], 0, 'down')).toBeNull();
        expect(moveFocus([], 0, 'down')).toBeNull();
        expect(moveFocus([PLAY], 3, 'down')).toBeNull();
    });
});

const key = (k: string, over: Partial<MenuKeyEvent> = {}): MenuKeyEvent =>
    ({ key: k, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...over });

describe('intentForKey', () => {
    it('arrows and WASD (either case) move', () => {
        expect(intentForKey(key('ArrowUp'))).toBe('up');
        expect(intentForKey(key('ArrowRight'))).toBe('right');
        expect(intentForKey(key('w'))).toBe('up');
        expect(intentForKey(key('A'))).toBe('left');
        expect(intentForKey(key('s'))).toBe('down');
        expect(intentForKey(key('D'))).toBe('right');
    });
    it('Enter / Space confirm and Escape goes back', () => {
        expect(intentForKey(key('Enter'))).toBe('confirm');
        expect(intentForKey(key(' '))).toBe('confirm');
        expect(intentForKey(key('Escape'))).toBe('back');
    });
    it('moves repeat with the OS key-repeat, but confirm / back need a fresh press', () => {
        expect(intentForKey(key('ArrowDown', { repeat: true }))).toBe('down');
        expect(intentForKey(key('Enter', { repeat: true }))).toBeNull();
        expect(intentForKey(key(' ', { repeat: true }))).toBeNull();
        expect(intentForKey(key('Escape', { repeat: true }))).toBeNull();
    });
    it('chords and other keys are left alone', () => {
        expect(intentForKey(key('w', { ctrlKey: true }))).toBeNull();
        expect(intentForKey(key('a', { metaKey: true }))).toBeNull();
        expect(intentForKey(key('Enter', { altKey: true }))).toBeNull();
        expect(intentForKey(key('m'))).toBeNull();
        expect(intentForKey(key('Tab'))).toBeNull();
    });
});

describe('decideIntroAction', () => {
    const boot = { resume: false, started: false };
    const paused = { resume: true, started: false };

    it('moves and confirm behave the same on boot and mid-cave', () => {
        for (const ctx of [boot, paused]) {
            expect(decideIntroAction('left', ctx)).toBe('move');
            expect(decideIntroAction('down', ctx)).toBe('move');
            expect(decideIntroAction('confirm', ctx)).toBe('activate');
        }
    });
    it('back resumes a mid-cave menu and is a safe no-op on the boot screen', () => {
        expect(decideIntroAction('back', paused)).toBe('play');
        expect(decideIntroAction('back', boot)).toBe('none');
    });
    it('Start takes the Play path on both', () => {
        expect(decideIntroAction('start', paused)).toBe('play');
        expect(decideIntroAction('start', boot)).toBe('play');
    });
    it('everything is ignored once an action was taken (first press wins)', () => {
        for (const intent of ['up', 'down', 'left', 'right', 'confirm', 'back', 'start'] as const) {
            expect(decideIntroAction(intent, { resume: true, started: true })).toBe('none');
            expect(decideIntroAction(intent, { resume: false, started: true })).toBe('none');
        }
    });
});

describe('decideIntroAction: Modes drawer open', () => {
    const bootDrawer = { resume: false, started: false, drawerOpen: true };
    const pausedDrawer = { resume: true, started: false, drawerOpen: true };

    it('back and Start close only the drawer, never take the Play path (boot or mid-cave)', () => {
        for (const ctx of [bootDrawer, pausedDrawer]) {
            expect(decideIntroAction('back', ctx)).toBe('closeDrawer');
            expect(decideIntroAction('start', ctx)).toBe('closeDrawer');
        }
    });
    it('moves and confirm still move / press inside the drawer', () => {
        for (const ctx of [bootDrawer, pausedDrawer]) {
            expect(decideIntroAction('down', ctx)).toBe('move');
            expect(decideIntroAction('confirm', ctx)).toBe('activate');
        }
    });
    it('a closed drawer changes nothing', () => {
        expect(decideIntroAction('back', { resume: true, started: false, drawerOpen: false })).toBe('play');
        expect(decideIntroAction('back', { resume: false, started: false, drawerOpen: false })).toBe('none');
    });
    it('everything is ignored once an action was taken', () => {
        expect(decideIntroAction('back', { ...pausedDrawer, started: true })).toBe('none');
        expect(decideIntroAction('confirm', { ...bootDrawer, started: true })).toBe('none');
    });
});

describe('moveFocus: Modes pill top-left, Mute top-right', () => {
    const MODES: Rect = { x: 12, y: 12, w: 120, h: 48 };
    /** Same DOM order as IntroOverlay: Play, Practice, cards, Modes, Mute. */
    const CORNERS = [PLAY, SECONDARY, ...cardRow(5, 400), MODES, MUTE];
    const iModes = 7, iMuteC = 8;

    it('Up from Play reaches a top corner', () => {
        expect([iModes, iMuteC]).toContain(moveFocus(CORNERS, iPlay, 'up'));
    });
    it('Left / Right walk between the two corner controls', () => {
        expect(moveFocus(CORNERS, iMuteC, 'left')).toBe(iModes);
        expect(moveFocus(CORNERS, iModes, 'right')).toBe(iMuteC);
        expect(moveFocus(CORNERS, iModes, 'left')).toBeNull();
    });
    it('Down from Modes drops to the nearest control below', () => {
        expect(moveFocus(CORNERS, iModes, 'down')).not.toBeNull();
        expect(moveFocus(CORNERS, iModes, 'down')).not.toBe(iMuteC);
    });
});

describe('moveFocus: inside the Modes drawer (rows, then Close)', () => {
    // Side sheet on the right: Close in the header, one full-width switch row below it
    const ROW: Rect = { x: 900, y: 90, w: 280, h: 64 };
    const CLOSE: Rect = { x: 1130, y: 20, w: 48, h: 48 };
    const DRAWER = [ROW, CLOSE];

    it('Up from the row reaches Close and Down returns', () => {
        expect(moveFocus(DRAWER, 0, 'up')).toBe(1);
        expect(moveFocus(DRAWER, 1, 'down')).toBe(0);
    });
    it('Left / Right from the row go nowhere (no escape from the drawer scope)', () => {
        expect(moveFocus(DRAWER, 0, 'left')).toBeNull();
        expect(moveFocus(DRAWER, 0, 'right')).toBeNull();
    });
});

describe('tabStep: Tab stays inside the open Modes drawer', () => {
    it('Tab walks forward and wraps from the last item to the first', () => {
        expect(tabStep(3, 0, false)).toBe(1);
        expect(tabStep(3, 1, false)).toBe(2);
        expect(tabStep(3, 2, false)).toBe(0);
    });
    it('Shift+Tab walks back and wraps from the first item to the last', () => {
        expect(tabStep(3, 2, true)).toBe(1);
        expect(tabStep(3, 0, true)).toBe(2);
    });
    it('from outside the items (panel focused after a pointer open): first, or last with Shift', () => {
        expect(tabStep(3, -1, false)).toBe(0);
        expect(tabStep(3, -1, true)).toBe(2);
    });
    it('a single item keeps focus', () => {
        expect(tabStep(1, 0, false)).toBe(0);
        expect(tabStep(1, 0, true)).toBe(0);
    });
});
