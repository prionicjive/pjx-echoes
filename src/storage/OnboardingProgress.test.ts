import { describe, expect, it } from 'vitest';
import { DEFAULT_ONBOARDING, OnboardingProgress, sanitizeOnboarding, type OnboardingData, type OnboardingStore } from './OnboardingProgress';

function memoryStore(initial: OnboardingData = { practiceDone: false, seen: [] }): OnboardingStore & { data: () => OnboardingData } {
    let data = initial;
    return { get: () => data, update: patch => { data = { ...data, ...patch }; }, data: () => data };
}

describe('sanitizeOnboarding', () => {
    it.each([null, undefined, 42, 'x', [], {}, { practiceDone: 'yes' }, { seen: 'tag:Torch' }])('falls back to the defaults for %j', raw => {
        expect(sanitizeOnboarding(raw, DEFAULT_ONBOARDING)).toEqual(DEFAULT_ONBOARDING);
    });

    it('keeps valid keys once, and drops the rest', () => {
        expect(sanitizeOnboarding({ practiceDone: true, seen: ['tag:Torch', 7, '', 'tag:Torch', 'x'.repeat(41), 'moment:sting'] }, DEFAULT_ONBOARDING))
            .toEqual({ practiceDone: true, seen: ['tag:Torch', 'moment:sting'] });
    });
});

describe('OnboardingProgress', () => {
    it('marks practice done and saves the tips as they are said', () => {
        const store = memoryStore();
        const progress = new OnboardingProgress(store);
        expect(progress.practiceDone).toBe(false);
        progress.markPracticeDone();
        expect(progress.practiceDone).toBe(true);
        const seen = progress.seenStore();
        expect(seen.has('tag:Torch')).toBe(false);
        seen.add('tag:Torch');
        seen.add('tag:Torch');
        expect(seen.has('tag:Torch')).toBe(true);
        expect(store.data().seen).toEqual(['tag:Torch']);
    });
});
