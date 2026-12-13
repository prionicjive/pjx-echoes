/**
 * Vercel function behind the friends-and-family playtest page (`/playtest.html`).
 *
 * POST: a tester's whole answer set ({ round, tester, name, devs, answers }), saved as one private
 *   blob per tester (`playtest/<round>/<tester>.json`), overwritten on every save.
 * GET ?round=<id>&tester=<id>: that tester's own record (404 before their first save).
 * GET ?round=<id>: every tester's record for that round, only with the `x-playtest-key` header equal
 *   to the PLAYTEST_KEY environment variable (the owner view's key field).
 *
 * Needs a private Vercel Blob store connected to the project (BLOB_READ_WRITE_TOKEN) and PLAYTEST_KEY.
 * Validation is the pure `parsePlaytestSave` (src/playtest/PlaytestPayload.ts).
 */
import { get, list, put } from '@vercel/blob';
import { PLAYTEST_ROUNDS, isTesterId, parsePlaytestSave, playtestPath } from '../src/playtest/PlaytestPayload.js';

const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });

/** A tester's own record (their id is a random UUID only their devices know), so answers follow them. */
async function readOne(round: string, tester: string): Promise<Response> {
    if (!PLAYTEST_ROUNDS.includes(round) || !isTesterId(tester)) return json(400, { error: 'bad request' });
    if (!process.env.BLOB_READ_WRITE_TOKEN) return json(503, { error: 'storage not set up' });
    const got = await get(playtestPath(round, tester), { access: 'private', useCache: false }).catch(() => null);
    if (!got || got.statusCode !== 200) return json(404, { error: 'none yet' });
    return json(200, { record: JSON.parse(await new Response(got.stream).text()) });
}

export async function POST(request: Request): Promise<Response> {
    if (!process.env.BLOB_READ_WRITE_TOKEN) return json(503, { error: 'storage not set up' });
    const parsed = parsePlaytestSave(await request.text(), new Date().toISOString());
    if (!parsed.ok) return json(400, { error: parsed.error });
    const { record } = parsed;
    try {
        await put(playtestPath(record.round, record.tester), JSON.stringify(record), {
            access: 'private',
            addRandomSuffix: false,
            allowOverwrite: true,
            contentType: 'application/json',
        });
    } catch {
        return json(502, { error: 'save failed' });
    }
    return json(200, { ok: true, savedAt: record.savedAt });
}

export async function GET(request: Request): Promise<Response> {
    const params = new URL(request.url).searchParams;
    const tester = params.get('tester');
    if (tester !== null) return readOne(params.get('round') ?? '', tester);
    const key = process.env.PLAYTEST_KEY;
    if (!key || request.headers.get('x-playtest-key') !== key) return json(401, { error: 'wrong key' });
    const round = params.get('round') ?? '';
    if (!PLAYTEST_ROUNDS.includes(round)) return json(400, { error: 'unknown round' });
    const records: unknown[] = [];
    let cursor: string | undefined;
    do {
        const page = await list({ prefix: `playtest/${round}/`, cursor });
        for (const b of page.blobs) {
            const got = await get(b.pathname, { access: 'private', useCache: false });
            if (got && got.statusCode === 200) {
                try {
                    records.push(JSON.parse(await new Response(got.stream).text()));
                } catch {
                    // a blob that is not JSON is skipped
                }
            }
        }
        cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return json(200, { round, testers: records });
}
