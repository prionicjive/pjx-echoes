import { describe, expect, it } from 'vitest';
import { DEFAULT_ONBOARDING, OnboardingProgress, sanitizeOnboarding, type OnboardingData, type OnboardingStore } from './OnboardingProgress';

function memoryStore(initial: OnboardingData = { tutorialDone: false, seen: [] }): OnboardingStore & { data: () => OnboardingData } {
    let data = initial;
    return { get: () => data, update: patch => { data = { ...data, ...patch }; }, data: () => data };
}

describe('sanitizeOnboarding', () => {
    it.each([null, undefined, 42, 'x', [], {}, { tutorialDone: 'yes' }, { seen: 'tag:Torch' }])('falls back to the defaults for %j', raw => {
        expect(sanitizeOnboarding(raw, DEFAULT_ONBOARDING)).toEqual(DEFAULT_ONBOARDING);
    });

    it('keeps valid keys once, and drops the rest', () => {
        expect(sanitizeOnboarding({ tutorialDone: true, seen: ['tag:Torch', 7, '', 'tag:Torch', 'x'.repeat(41), 'moment:sting'] }, DEFAULT_ONBOARDING))
            .toEqual({ tutorialDone: true, seen: ['tag:Torch', 'moment:sting'] });
    });
});

describe('OnboardingProgress', () => {
    it('marks tutorial done and saves the tips as they are said', () => {
        const store = memoryStore();
        const progress = new OnboardingProgress(store);
        expect(progress.tutorialDone).toBe(false);
        progress.markTutorialDone();
        expect(progress.tutorialDone).toBe(true);
        const seen = progress.seenStore();
        expect(seen.has('tag:Torch')).toBe(false);
        seen.add('tag:Torch');
        seen.add('tag:Torch');
        expect(seen.has('tag:Torch')).toBe(true);
        expect(store.data().seen).toEqual(['tag:Torch']);
    });
});
