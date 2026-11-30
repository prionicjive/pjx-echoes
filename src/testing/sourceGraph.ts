// Test-only helpers for the guardrail suites (architecture, config invariants, doc references).
// Pure Node: reads and parses source text with the TypeScript compiler API. No PIXI, no DOM.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export const SRC_DIR = fileURLToPath(new URL('../', import.meta.url));
export const ROOT_DIR = path.resolve(SRC_DIR, '..');

/** Repo-relative path with forward slashes, for readable failure messages. */
export const rel = (file: string): string => path.relative(ROOT_DIR, file).split(path.sep).join('/');

const sourceCache = new Map<string, string>();
function readText(file: string): string {
    let text = sourceCache.get(file);
    if (text === undefined) sourceCache.set(file, text = fs.readFileSync(file, 'utf8'));
    return text;
}

/** Every `.ts` file under src/ (absolute paths, sorted). Tests are excluded unless asked for. */
export function listSourceFiles(opts: { includeTests?: boolean } = {}): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
                if (opts.includeTests || !entry.name.endsWith('.test.ts')) out.push(full);
            }
        }
    };
    walk(SRC_DIR);
    return out.sort();
}

/** Finds a source file by basename (`GameFlow` -> src/core/GameFlow.ts). Throws unless exactly one matches. */
export function findSourceByName(name: string): string {
    const matches = listSourceFiles().filter(f => path.basename(f) === `${name}.ts`);
    if (matches.length !== 1) {
        throw new Error(`Expected exactly one src file named ${name}.ts, found ${matches.length}: ${matches.map(rel).join(', ')}`);
    }
    return matches[0];
}

const astCache = new Map<string, ts.SourceFile>();
export function parseFile(file: string): ts.SourceFile {
    let sf = astCache.get(file);
    if (!sf) astCache.set(file, sf = ts.createSourceFile(file, readText(file), ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS));
    return sf;
}

/** Every `import`/`export ... from`/`import x = require()`/`import('x')` specifier in a source text. */
export function moduleSpecifiers(sf: ts.SourceFile): string[] {
    const specs: string[] = [];
    const visit = (node: ts.Node) => {
        if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
            specs.push(node.moduleSpecifier.text);
        } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)
            && ts.isStringLiteral(node.moduleReference.expression)) {
            specs.push(node.moduleReference.expression.text);
        } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
            && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
            specs.push(node.arguments[0].text);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return specs;
}

const runtimeImportCache = new Map<string, string[]>();
/**
 * Specifiers that survive transpilation, i.e. what Vite/esbuild/Vitest actually load at runtime.
 * `import type` and value-style imports that are only used as types are erased, exactly as in the
 * real build (this is why `verbatimModuleSyntax` is deliberately NOT enabled: it would keep them).
 */
function runtimeImports(file: string): string[] {
    let specs = runtimeImportCache.get(file);
    if (!specs) {
        const out = ts.transpileModule(readText(file), {
            fileName: file,
            compilerOptions: {
                target: ts.ScriptTarget.ES2020,
                module: ts.ModuleKind.ESNext,
                isolatedModules: true,
                verbatimModuleSyntax: false,
                removeComments: true,
            },
        }).outputText;
        specs = moduleSpecifiers(ts.createSourceFile(file, out, ts.ScriptTarget.ES2020, true, ts.ScriptKind.JS));
        runtimeImportCache.set(file, specs);
    }
    return specs;
}

const isRelative = (spec: string) => spec.startsWith('./') || spec.startsWith('../');

/** Resolves a relative specifier to an existing `.ts` file, or null (non-TS assets such as .css return null). */
function resolveRelative(from: string, spec: string): string | null {
    const base = path.resolve(path.dirname(from), spec);
    const candidates = [base, `${base}.ts`, path.join(base, 'index.ts')];
    for (const c of candidates) {
        if (c.endsWith('.ts') && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    }
    return null;
}

export interface GraphWalk {
    /** Every src file reachable from the entry through runtime imports (entry included). */
    visited: Set<string>;
    /** Parent pointers, to print the import chain that leads to a violation. */
    parent: Map<string, string | null>;
    /** Bare (package) and non-TS imports found along the way: which file imported what. */
    external: { file: string; spec: string }[];
    /** Relative imports that could not be resolved to a `.ts` file (non-asset). */
    unresolved: { file: string; spec: string }[];
}

const ASSET_RE = /\.(css|scss|less|png|jpe?g|gif|svg|webp|mp3|ogg|wav|json|woff2?|ttf)(\?.*)?$/i;

/** Walks the runtime import graph (transitively) from one entry file. */
export function walkRuntimeImports(entry: string): GraphWalk {
    const visited = new Set<string>([entry]);
    const parent = new Map<string, string | null>([[entry, null]]);
    const external: GraphWalk['external'] = [];
    const unresolved: GraphWalk['unresolved'] = [];
    const queue = [entry];
    while (queue.length) {
        const file = queue.shift()!;
        for (const spec of runtimeImports(file)) {
            if (!isRelative(spec)) {
                external.push({ file, spec });
                continue;
            }
            const target = resolveRelative(file, spec);
            if (!target) {
                if (ASSET_RE.test(spec)) external.push({ file, spec });
                else unresolved.push({ file, spec });
                continue;
            }
            if (!visited.has(target)) {
                visited.add(target);
                parent.set(target, file);
                queue.push(target);
            }
        }
    }
    return { visited, parent, external, unresolved };
}

/** `Entry.ts -> A.ts -> B.ts` chain from the walk's entry to `file`. */
export function chainTo(walk: GraphWalk, file: string): string {
    const chain: string[] = [];
    for (let f: string | null | undefined = file; f; f = walk.parent.get(f)) chain.unshift(path.basename(f));
    return chain.join(' -> ');
}

/** Every identifier a file *declares* (class, function, variable, property, method, parameter, enum member...). */
export function declaredNames(sf: ts.SourceFile): Set<string> {
    const names = new Set<string>();
    const visit = (node: ts.Node) => {
        const name = (node as { name?: ts.Node }).name;
        // Property accesses and import/export specifiers only *reference* names; they declare nothing.
        const references = ts.isPropertyAccessExpression(node) || ts.isImportSpecifier(node) || ts.isExportSpecifier(node);
        if (name && ts.isIdentifier(name) && !references) names.add(name.text);
        if (ts.isShorthandPropertyAssignment(node)) names.add(node.name.text);
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return names;
}
