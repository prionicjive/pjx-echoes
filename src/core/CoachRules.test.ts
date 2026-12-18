import { describe, expect, it } from 'vitest';
import { Config } from '../config/Config';
import { OnboardingConfig, TAG_SUBJECTS, TEACH_STYLES, isTeachStyle } from '../config/OnboardingConfig';
import { CoachRules, memorySeenStore, practiceRequired, type CoachFrame } from './CoachRules';

const calm: CoachFrame = { lightRadius: 7, stings: 0, stalkerHits: 0, sentriesCollected: 0, sentryTarget: 0 };
const rules = (style: 'quiet' | 'brief' | 'guided', seen = memorySeenStore()) => new CoachRules(style, OnboardingConfig, seen);

describe('CoachRules', () => {
    it('quiet says nothing at all', () => {
        const r = rules('quiet');
        expect(r.enterCave(0, true)).toEqual([]);
        expect(r.frame({ lightRadius: 2, stings: 1, stalkerHits: 1, sentriesCollected: 3, sentryTarget: 3 })).toEqual([]);
        for (const s of TAG_SUBJECTS) {
            expect(r.wantsTag(s)).toBe(false);
            expect(r.sighted(s)).toBeNull();
        }
    });

    it('brief: one-line tags, once each, and no room notes', () => {
        const r = rules('brief');
        expect(r.enterCave(0, false)).toEqual([]);
        expect(r.sighted('Torch')).toEqual({ kind: 'tag', subject: 'Torch', name: 'Torch', line: OnboardingConfig.tags.Torch.brief, more: null });
        expect(r.wantsTag('Torch')).toBe(false);
        expect(r.sighted('Torch')).toBeNull();
    });

    it('guided: room notes once, a second line on tags, and the note silences the moment it already says', () => {
        const r = rules('guided');
        expect(r.enterCave(0, false)).toEqual([{ kind: 'note', title: 'Light', text: OnboardingConfig.roomNotes[0].text }]);
        expect(r.enterCave(0, false)).toEqual([]); // a light-out restart of the same room
        expect(r.frame({ ...calm, lightRadius: 2.8 })).toEqual([]); // Room 1's dim start: the note said it
        expect(r.sighted('Stalker')).toMatchObject({ kind: 'tag', more: OnboardingConfig.tags.Stalker.more });
        const last = OnboardingConfig.roomNotes.length - 1;
        expect(r.enterCave(last, true).map(c => c.kind)).toEqual(['note']); // its note covers the fade line
    });

    it('moments fire once each, as they happen, sting before low light', () => {
        const r = rules('brief');
        expect(r.frame(calm)).toEqual([]);
        const stung = r.frame({ ...calm, stings: 2, lightRadius: 3 });
        expect(stung.map(c => c.kind === 'line' && c.key)).toEqual(['sting', 'lowLight']);
        expect(r.frame({ ...calm, stings: 2, lightRadius: 3 })).toEqual([]);
        expect(r.frame({ ...calm, stalkerHits: 1 }).map(c => c.kind === 'line' && c.key)).toEqual(['stalkerHit']);
        expect(r.frame({ ...calm, sentriesCollected: 2, sentryTarget: 3 })).toEqual([]);
        expect(r.frame({ ...calm, sentriesCollected: 3, sentryTarget: 3 }).map(c => c.kind === 'line' && c.key)).toEqual(['mapped']);
    });

    it('the fade line plays on the first cave that fades, never on one that does not', () => {
        const r = rules('brief');
        expect(r.enterCave(null, false)).toEqual([]);
        expect(r.enterCave(null, true).map(c => c.kind === 'line' && c.key)).toEqual(['fading']);
        expect(r.enterCave(null, true)).toEqual([]);
    });

    it('a saved tip is never said again (another session, same device)', () => {
        const seen = memorySeenStore(['tag:Sentry', 'moment:sting']);
        const r = rules('brief', seen);
        expect(r.sighted('Sentry')).toBeNull();
        expect(r.frame({ ...calm, stings: 1 })).toEqual([]);
    });
});

describe('practiceRequired', () => {
    const base = { policy: true, forced: false, levelsCompleted: 0, practiceDone: false, doneThisSession: false };
    it('sends a brand-new player through practice when the policy asks', () => {
        expect(practiceRequired(base)).toBe(true);
        expect(practiceRequired({ ...base, policy: false })).toBe(false);
        expect(practiceRequired({ ...base, levelsCompleted: 1 })).toBe(false);
        expect(practiceRequired({ ...base, practiceDone: true })).toBe(false);
    });
    it('?debug&firstrun forces it whatever is saved, until practice is finished this session', () => {
        const forced = { ...base, policy: false, forced: true, levelsCompleted: 9, practiceDone: true };
        expect(practiceRequired(forced)).toBe(true);
        expect(practiceRequired({ ...forced, doneThisSession: true })).toBe(false);
    });
});

describe('OnboardingConfig', () => {
    it('styles parse, and the default is one of them', () => {
        expect(TEACH_STYLES.every(isTeachStyle)).toBe(true);
        expect(isTeachStyle('loud')).toBe(false);
        expect(isTeachStyle(OnboardingConfig.defaultStyle)).toBe(true);
    });
    it('has a guided note for every practice room', () => {
        expect(OnboardingConfig.roomNotes).toHaveLength(Config.Practice.rooms.length);
    });
    it('the Stalker copy counts three pulses, as the Stalker has', () => {
        expect(Config.Stalker.hp).toBe(3);
    });
    it('the low-light line comes before the light goes out', () => {
        expect(OnboardingConfig.lowLightRadius).toBeGreaterThan(Config.Player.lightOutRadius);
    });
});
