/**
 * The friends-and-family playtest page (`public/playtest.html`) saves each tester's answers through
 * `api/playtest.ts` into Vercel Blob. This module is the pure gate in front of that store: it turns an
 * untrusted request body into the exact record that gets saved, or says why it was refused.
 * Nothing here touches the network; the function file and the tests both import it.
 */

/** Rounds the endpoint accepts. A new round adds its id here and to the page's `ROUND.id`. */
export const PLAYTEST_ROUNDS: readonly string[] = ['v070-beta'];

const ID = /^[a-z0-9-]{8,64}$/;

/** A tester id: the page's random UUID (lowercase), so it is also safe as a blob file name. */
export const isTesterId = (x: string): boolean => ID.test(x);
const ITEM = /^[a-z0-9-]{1,40}$/;
const MAX_ITEMS = 60;
const MAX_BODY = 64 * 1024;

/** One item's answer, as the page stores it: verdict, 1-5 rating, picked choices, notes, device, time. */
interface PlaytestAnswer {
    v?: string;
    s?: number;
    c?: string[];
    t?: string;
    dev?: string;
    at?: string;
}

/** What one tester's blob holds. */
interface PlaytestRecord {
    round: string;
    tester: string;
    name: string;
    devs: string[];
    answers: Record<string, PlaytestAnswer>;
    savedAt: string;
}

export type PlaytestParse = { ok: true; record: PlaytestRecord } | { ok: false; error: string };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max: number): string | undefined => (typeof x === 'string' ? x.slice(0, max) : undefined);

function answer(x: unknown): PlaytestAnswer | null {
    if (!isObj(x)) return null;
    const a: PlaytestAnswer = {};
    const v = str(x.v, 40);
    if (v) a.v = v;
    if (typeof x.s === 'number' && Number.isInteger(x.s) && x.s >= 1 && x.s <= 5) a.s = x.s;
    if (Array.isArray(x.c)) {
        const c = x.c.filter((e): e is string => typeof e === 'string').slice(0, 6).map(e => e.slice(0, 60));
        if (c.length) a.c = c;
    }
    const t = str(x.t, 4000);
    if (t && t.trim()) a.t = t;
    const dev = str(x.dev, 20);
    if (dev) a.dev = dev;
    const at = str(x.at, 40);
    if (at) a.at = at;
    return a;
}

/** The blob path of one tester's answers. */
export const playtestPath = (round: string, tester: string): string => `playtest/${round}/${tester}.json`;

/**
 * Validates a save request body (its raw text) and returns the record to store. `now` is the save time
 * (injected so tests are deterministic). Unknown fields are dropped and long strings clipped, so the
 * stored shape is always the one above.
 */
export function parsePlaytestSave(body: string, now: string): PlaytestParse {
    if (body.length > MAX_BODY) return { ok: false, error: 'too large' };
    let raw: unknown;
    try {
        raw = JSON.parse(body);
    } catch {
        return { ok: false, error: 'not JSON' };
    }
    if (!isObj(raw)) return { ok: false, error: 'not an object' };
    const round = raw.round;
    if (typeof round !== 'string' || !PLAYTEST_ROUNDS.includes(round)) return { ok: false, error: 'unknown round' };
    const tester = raw.tester;
    if (typeof tester !== 'string' || !isTesterId(tester)) return { ok: false, error: 'bad tester id' };
    const answers: Record<string, PlaytestAnswer> = {};
    if (raw.answers !== undefined) {
        if (!isObj(raw.answers)) return { ok: false, error: 'bad answers' };
        const keys = Object.keys(raw.answers);
        if (keys.length > MAX_ITEMS) return { ok: false, error: 'too many answers' };
        for (const k of keys) {
            if (!ITEM.test(k)) continue;
            const a = answer(raw.answers[k]);
            if (a && Object.keys(a).length) answers[k] = a;
        }
    }
    const devs = Array.isArray(raw.devs)
        ? raw.devs.filter((d): d is string => typeof d === 'string').slice(0, 6).map(d => d.slice(0, 20))
        : [];
    return {
        ok: true,
        record: { round, tester, name: (str(raw.name, 60) ?? '').trim(), devs, answers, savedAt: now },
    };
}
