// Doc-drift guardrail: every backticked code reference in CLAUDE.md, docs/*.md and docs/audits/*.md
// (`Name.member`, `Name.member()`, `fn()`) must still exist in src/. Renaming or deleting a symbol
// without updating the docs fails here. docs/audits/archive/ holds superseded audits kept as history,
// so it is not read. Pure Node, text + AST only.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { declaredNames, listSourceFiles, parseFile, ROOT_DIR, SRC_DIR } from './sourceGraph';

/**
 * References that legitimately do NOT live in src/. Keep this small; every entry needs a reason, and
 * the "no stale allowlist entries" test fails if an entry stops matching anything in the docs.
 * A `string` matches a whole token; a `RegExp` is tested against the whole token.
 */
const ALLOWLIST: { match: string | RegExp; reason: string }[] = [
    { match: /^PIXI\./, reason: 'PIXI.js API (external library)' },
    { match: 'Howler.masterGain', reason: 'Howler.js global (external library)' },
    { match: 'Howler.autoSuspend', reason: 'Howler.js global (external library)' },
    { match: 'Config.X', reason: 'placeholder in the "Config barrel pattern" gotcha, not a real key' },
    { match: 'world.step()', reason: 'Planck.js World.step (external library)' },
    { match: 'preview()', reason: "Vite's preview() API (scripts/generate-og.mjs), not a src symbol" },
    { match: 'removeChildren()', reason: 'PIXI.Container.removeChildren (external library)' },
    { match: 'gfx.stroke()', reason: 'PIXI.Graphics.stroke on a local Graphics (external library)' },
    { match: 'Array.from', reason: 'JavaScript built-in' },
    { match: 'clientsClaim()', reason: 'workbox-core export (external library) that sw.ts deliberately no longer calls' },
    { match: 'skipWaiting()', reason: 'ServiceWorkerGlobalScope method (web platform) that sw.ts deliberately no longer calls' },
    { match: 'import()', reason: 'JavaScript dynamic import, named in the audit as absent from src/' },
    { match: 'worldContainer.filters', reason: 'PIXI.Container.filters (external library)' },
    { match: 'import.meta.env.DEV', reason: 'Vite env flag (build tooling)' },
    { match: 'window.__echoesLeak()', reason: 'browser global that dev/LeakCheck.ts assigns through a cast, so it is not a declaration' },
    { match: 'Level.revealCleared', reason: 'the 2026-12-09 audit (L-1) names the pre-#204 last-Stalker reveal, replaced by the shared MapRevealLayer (history)' },
    { match: 'Debug.createVisibleWalls', reason: 'docs/perf-history.md names it as REMOVED (history), so it must not exist' },
];

/** Tokens that end in a file extension are file names, not symbols (`Config.ts`, `README.txt`, `CLAUDE.md`). */
const FILE_EXT = /\.(ts|tsx|js|mjs|json|md|txt|html|css|png|svg|yml|yaml|mp3|ogg|webmanifest)(\(\))?$/;

const TOKEN = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*(\(\))?$/;

/** The `.md` files directly in `dir` (not in its subfolders), sorted. */
const markdownIn = (dir: string) => fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort().map(f => path.join(dir, f));

function docFiles(): string[] {
    const docsDir = path.join(ROOT_DIR, 'docs');
    return [path.join(ROOT_DIR, 'CLAUDE.md'), ...markdownIn(docsDir), ...markdownIn(path.join(docsDir, 'audits'))];
}

/** Inline-code tokens that look like `Name.member`, `Name.member()` or `fn()`; fenced blocks are skipped. */
function extractRefs(markdown: string): string[] {
    const inline = markdown.replace(/```[\s\S]*?```/g, '');
    const refs: string[] = [];
    for (const m of inline.matchAll(/`([^`\n]+)`/g)) {
        const token = m[1].trim();
        if (!TOKEN.test(token) || FILE_EXT.test(token)) continue;
        if (token.includes('.') || token.endsWith('()')) refs.push(token);
    }
    return refs;
}

const isAllowed = (token: string) => ALLOWLIST.some(a => (typeof a.match === 'string' ? a.match === token : a.match.test(token)));

// ---- symbol index -------------------------------------------------------------------------------

const srcFiles = listSourceFiles();
const namesByFile = new Map(srcFiles.map(f => [f, declaredNames(parseFile(f))]));
const declaredAnywhere = new Set<string>();
const filesDeclaring = new Map<string, string[]>();
for (const [file, names] of namesByFile) {
    for (const n of names) {
        declaredAnywhere.add(n);
        (filesDeclaring.get(n) ?? filesDeclaring.set(n, []).get(n)!).push(file);
    }
}
// File basenames count as symbols too (`GameFlow` the module).
for (const f of srcFiles) {
    const base = path.basename(f, '.ts');
    declaredAnywhere.add(base);
    (filesDeclaring.get(base) ?? filesDeclaring.set(base, []).get(base)!).push(f);
}
const configFiles = srcFiles.filter(f => f.startsWith(path.join(SRC_DIR, 'config') + path.sep));

/** Returns a human-readable problem, or null when the reference resolves. */
function resolveRef(token: string): string | null {
    const segments = token.replace(/\(\)$/, '').split('.');
    const [head, ...rest] = segments;
    // Docs shorthand: `GameFeel.X` means `Config.GameFeel.X` (declared in GameFeelConfig.ts).
    const configAlias = filesDeclaring.get(`${head}Config`);
    if (!declaredAnywhere.has(head) && !configAlias) return `\`${head}\` is not declared anywhere in src/`;
    if (/^[a-z]/.test(head)) {
        // Instance variable (`light.tweenables`): its type is not resolvable from text, so require each member to be declared somewhere in src/.
        const missing = rest.find(segment => !declaredAnywhere.has(segment));
        return missing ? `\`${missing}\` (member of instance \`${head}\`) is not declared anywhere in src/` : null;
    }
    // Members may be declared in any file that declares the head symbol (+ all config files for `Config.*`).
    const homes = [...(filesDeclaring.get(head) ?? []), ...(configAlias ?? [])];
    if (head === 'Config') homes.push(...configFiles);
    const members = new Set<string>();
    for (const file of homes) for (const n of namesByFile.get(file) ?? []) members.add(n);
    for (const segment of rest) {
        if (!members.has(segment)) return `\`${head}\` has no \`${segment}\` (looked in ${homes.map(f => path.relative(SRC_DIR, f)).join(', ')})`;
    }
    return null;
}

describe('docs reference real symbols', () => {
    const refsByDoc = docFiles().map(file => ({ file: path.relative(ROOT_DIR, file), refs: extractRefs(fs.readFileSync(file, 'utf8')) }));

    it('parses a plausible number of references (guards against a broken extractor)', () => {
        const total = refsByDoc.reduce((n, d) => n + d.refs.length, 0);
        expect(total).toBeGreaterThan(80);
    });

    it('every `Name.member` / `fn()` reference exists in src/ (or is allowlisted)', () => {
        const problems: string[] = [];
        for (const { file, refs } of refsByDoc) {
            for (const token of new Set(refs)) {
                if (isAllowed(token)) continue;
                const problem = resolveRef(token);
                if (problem) problems.push(`${file}: \`${token}\`: ${problem}`);
            }
        }
        expect(problems).toEqual([]);
    });

    it('has no stale allowlist entries', () => {
        const allTokens = new Set(refsByDoc.flatMap(d => d.refs));
        const stale = ALLOWLIST.filter(a => ![...allTokens].some(t => (typeof a.match === 'string' ? a.match === t : a.match.test(t))));
        expect(stale.map(a => String(a.match))).toEqual([]);
    });
});
