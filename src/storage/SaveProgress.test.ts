import { describe, expect, it } from 'vitest';
import { DEFAULT_SAVE_PROGRESS, SaveProgress, sanitizeProgress, type SaveProgressData, type SaveProgressStore } from './SaveProgress';

function memoryStore(initial: SaveProgressData = { ...DEFAULT_SAVE_PROGRESS }): SaveProgressStore {
    let data = initial;
    return { get: () => data, update: patch => { data = { ...data, ...patch }; } };
}

describe('sanitizeProgress', () => {
    it.each([null, undefined, 42, 'x', [], {}, { levelsCompleted: -1 }, { levelsCompleted: NaN }, { levelsCompleted: '3' }, { lastSeed: 7 }])(
        'falls back to the defaults for %j', raw => {
            expect(sanitizeProgress(raw, DEFAULT_SAVE_PROGRESS)).toEqual(DEFAULT_SAVE_PROGRESS);
        });

    it('migrates the legacy combined skin save as it is (ARCH-6): the skin field is dropped', () => {
        expect(sanitizeProgress({ activeSkinId: 'ember', levelsCompleted: 4.7, lastSeed: 'abc' }, DEFAULT_SAVE_PROGRESS))
            .toEqual({ levelsCompleted: 4, lastSeed: 'abc' });
    });
});

describe('SaveProgress', () => {
    it('counts completed caves and gives the next depth', () => {
        const progress = new SaveProgress(memoryStore());
        expect(progress.nextDepth()).toBe(1);
        progress.recordLevelCompleted();
        progress.recordLevelCompleted();
        expect(progress.getLevelsCompleted()).toBe(2);
        expect(progress.nextDepth()).toBe(3);
    });

    it('remembers the last seed', () => {
        const progress = new SaveProgress(memoryStore());
        expect(progress.getLastSeed()).toBeNull();
        progress.setLastSeed('seed-1');
        expect(progress.getLastSeed()).toBe('seed-1');
    });
});
