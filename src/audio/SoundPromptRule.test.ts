import { describe, expect, it } from 'vitest';
import { decideSoundPrompt, type SoundPromptState } from './SoundPromptRule';

const base: SoundPromptState = {
    padUsed: true, audioLocked: true, muted: false, introOpen: true, playing: false, caveShown: false,
};

describe('decideSoundPrompt', () => {
    it('asks a pad player with locked audio next to Play on the intro', () => {
        expect(decideSoundPrompt(base)).toEqual({ intro: true, startCave: false, hideCave: false });
    });

    it('starts the in-cave line once play begins locked', () => {
        const d = decideSoundPrompt({ ...base, introOpen: false, playing: true });
        expect(d).toEqual({ intro: false, startCave: true, hideCave: false });
    });

    it('shows the in-cave line only once', () => {
        expect(decideSoundPrompt({ ...base, introOpen: false, playing: true, caveShown: true }).startCave).toBe(false);
    });

    it('waits while a transition holds input (not playing)', () => {
        expect(decideSoundPrompt({ ...base, introOpen: false, playing: false }).startCave).toBe(false);
    });

    it('never shows for touch, mouse or keyboard players (no pad press)', () => {
        for (const introOpen of [true, false]) {
            const d = decideSoundPrompt({ ...base, padUsed: false, introOpen, playing: !introOpen });
            expect(d).toEqual({ intro: false, startCave: false, hideCave: true });
        }
    });

    it('hides everything once a tap unlocks audio', () => {
        const d = decideSoundPrompt({ ...base, audioLocked: false, introOpen: false, playing: true });
        expect(d).toEqual({ intro: false, startCave: false, hideCave: true });
    });

    it('never asks a player who muted the game', () => {
        expect(decideSoundPrompt({ ...base, muted: true })).toEqual({ intro: false, startCave: false, hideCave: true });
    });
});
