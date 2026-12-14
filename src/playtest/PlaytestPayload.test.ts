import { describe, expect, it } from 'vitest';
import { parsePlaytestSave, playtestPath } from './PlaytestPayload';

const NOW = '2026-12-13T04:00:00.000Z';
const save = (o: unknown) => parsePlaytestSave(JSON.stringify(o), NOW);
const base = { round: 'v070-beta', tester: 'abcd1234-ef' };

describe('parsePlaytestSave', () => {
    it('keeps a valid save and stamps the time', () => {
        const r = save({ ...base, name: '  Sam ', devs: ['Phone'], answers: { chase: { v: 'Needs work', s: 5, t: 'fast', dev: 'Phone', at: 'x' } } });
        expect(r).toEqual({
            ok: true,
            record: { ...base, name: 'Sam', devs: ['Phone'], answers: { chase: { v: 'Needs work', s: 5, t: 'fast', dev: 'Phone', at: 'x' } }, savedAt: NOW },
        });
    });

    it('refuses unknown rounds, bad tester ids, non-JSON and oversize bodies', () => {
        expect(save({ ...base, round: 'v999' })).toEqual({ ok: false, error: 'unknown round' });
        expect(save({ ...base, tester: '../../etc' })).toEqual({ ok: false, error: 'bad tester id' });
        expect(save({ ...base, tester: 'short' })).toEqual({ ok: false, error: 'bad tester id' });
        expect(parsePlaytestSave('{', NOW)).toEqual({ ok: false, error: 'not JSON' });
        expect(parsePlaytestSave('x'.repeat(70000), NOW)).toEqual({ ok: false, error: 'too large' });
    });

    it('drops unknown fields, bad keys, empty answers and out-of-range ratings', () => {
        const r = save({ ...base, evil: 1, answers: { 'Bad Key': { v: 'x' }, ok: { s: 9, t: '   ', extra: 1 }, good: { s: 3, c: ['a', 7] } } });
        expect(r.ok && r.record).toEqual({ ...base, name: '', devs: [], answers: { good: { s: 3, c: ['a'] } }, savedAt: NOW });
    });

    it('clips long notes', () => {
        const r = save({ ...base, answers: { bugs: { t: 'y'.repeat(5000) } } });
        expect(r.ok && r.record.answers.bugs.t?.length).toBe(4000);
    });
});

describe('playtestPath', () => {
    it('files each tester under the round', () => {
        expect(playtestPath('v070-beta', 'abcd1234')).toBe('playtest/v070-beta/abcd1234.json');
    });
});
