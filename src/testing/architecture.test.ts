// Architecture guardrails (CLAUDE.md "Tests" + "Architecture" + "Gotchas"): the pure modules must stay loadable in
// plain Node, Howler stays behind AudioManager (both walk the real runtime import graph), and three prose rules are
// checked on the AST: no PIXI arc calls, one camera-shake call site, no GSAP on a Light outside Light.ts.
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import {
    chainTo, findSourceByName, listSourceFiles, moduleSpecifiers, parseFile, rel, walkRuntimeImports,
} from './sourceGraph';

/** Modules documented as pure (CLAUDE.md "Tests", docs/performance.md). Looked up by basename. */
const PURE_MODULES = [
    'CaveContourUtils', 'WallRegions', 'ContourPath', 'SpatialGrid', 'LightCulling', 'GameFlow',
    'GlowChunkPacker', 'LevelLifecycle', 'FlowLabels', 'DepthScaling', 'ActionMapping', 'AsciiRoom', 'leakStats', 'rollingStats',
    'movementForce', 'FixedStep', 'AnimationSlot', 'LightPolygon', 'LidarScan', 'LidarSurface', 'LidarCoverage', 'EdgeReveal', 'LidarWavefront', 'ColorMath', 'LevelBlueprint', 'TileKind', 'MapUtils',
    'EntityRegistry', 'EntitySpawn', 'DebugFlags', 'ContactRouting', 'Emitter', 'MenuNav', 'MenuPad', 'KeyEdges', 'ModeSettings', 'HardcoreMask', 'DebugReadout', 'NavGrid', 'StalkerBrain', 'StalkerGlow', 'StalkerFx', 'Aphorisms', 'PulseFront', 'LightHealth', 'PadEdges', 'MouseButtons', 'GateSolve', 'SoundPromptRule', 'EntityLook', 'EntityLooks', 'StalkerConfig', 'SaveProgress', 'TrailHistory', 'PlayerHealth', 'ScatteredEntities',
];

/** Packages that need a renderer, a physics engine, an audio device or the DOM. */
const FORBIDDEN_PACKAGE = /^(pixi\.js|pixi-filters|planck|gsap|howler)(\/|$)/;
const FORBIDDEN_ASSET = /\.(css|scss|png|jpe?g|svg|webp|mp3|ogg)(\?.*)?$/i;
const BROWSER_GLOBALS = new Set(['window', 'document']);

/** `window.x` / `document[x]` uses in a file, ignoring comments, strings and locally declared names. */
function browserGlobalUses(file: string): string[] {
    const sf = parseFile(file);
    const declared = new Set<string>();
    const uses: string[] = [];
    const collect = (node: ts.Node) => {
        if ((ts.isParameter(node) || ts.isVariableDeclaration(node)) && ts.isIdentifier(node.name)) declared.add(node.name.text);
        ts.forEachChild(node, collect);
    };
    collect(sf);
    const visit = (node: ts.Node) => {
        if ((ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
            && ts.isIdentifier(node.expression) && BROWSER_GLOBALS.has(node.expression.text)
            && !declared.has(node.expression.text)) {
            uses.push(`${node.expression.text} (line ${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1})`);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return uses;
}

describe('pure modules stay pure (no pixi.js / planck / gsap / howler / window / document)', () => {
    for (const name of PURE_MODULES) {
        it(`${name} has no impure transitive dependency`, () => {
            const entry = findSourceByName(name);
            const walk = walkRuntimeImports(entry);
            const violations: string[] = [];

            for (const { file, spec } of walk.external) {
                if (FORBIDDEN_PACKAGE.test(spec) || FORBIDDEN_ASSET.test(spec)) {
                    violations.push(`${path.basename(entry)} must stay pure but reaches "${spec}" via ${chainTo(walk, file)}`);
                }
            }
            for (const file of walk.visited) {
                for (const use of browserGlobalUses(file)) {
                    violations.push(`${path.basename(entry)} must stay pure but ${rel(file)} uses ${use} (chain: ${chainTo(walk, file)})`);
                }
            }
            for (const { file, spec } of walk.unresolved) {
                violations.push(`${rel(file)} imports "${spec}" which does not resolve to a .ts file`);
            }
            expect(violations).toEqual([]);
        });
    }

    it('the walk really follows imports (guards against a silently broken resolver)', () => {
        // FlowLabels -> Config -> every domain config; DepthScaling -> ProcGenLevelsConfig.
        const flow = walkRuntimeImports(findSourceByName('FlowLabels'));
        expect(flow.visited.has(findSourceByName('Config'))).toBe(true);
        expect(flow.visited.size).toBeGreaterThan(10);
        expect(walkRuntimeImports(findSourceByName('DepthScaling')).visited.has(findSourceByName('ProcGenLevelsConfig'))).toBe(true);
    });
});

describe('howler isolation', () => {
    it('only src/audio/AudioManager.ts imports howler', () => {
        const importers = listSourceFiles({ includeTests: true })
            .filter(file => moduleSpecifiers(parseFile(file)).some(spec => /^howler(\/|$)/.test(spec)))
            .map(rel);
        expect(importers).toEqual(['src/audio/AudioManager.ts']);
    });
});

// ---- prose rules from CLAUDE.md "Gotchas", enforced on the AST (comments and strings never match) ----------------

interface CallSite { file: string; line: number; text: string; node: ts.CallExpression }

/** Every call in `sf` whose callee is `<anything>.<name>(...)` with `name` accepted by `isName`. */
function memberCalls(sf: ts.SourceFile, file: string, isName: (name: string, receiver: ts.Expression) => boolean): CallSite[] {
    const out: CallSite[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && isName(node.expression.name.text, node.expression.expression)) {
            out.push({
                file, node,
                line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
                text: node.getText(sf).split('\n')[0],
            });
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return out;
}

const productionFiles = () => listSourceFiles().map(file => ({ file, sf: parseFile(file) }));
const fromSource = (code: string) => ts.createSourceFile('inline.ts', code, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
const describeSite = (c: CallSite) => `${rel(c.file)}:${c.line} ${c.text}`;

describe('never stroke PIXI arcs (CLAUDE.md Gotchas: NaN stroke vertices; trace curves as chords)', () => {
    const isArc = (name: string) => name === 'arc' || name === 'arcTo';

    it('no `.arc(` / `.arcTo(` call anywhere in src/ (use traceContourLoops-style chords)', () => {
        const calls = productionFiles().flatMap(({ file, sf }) => memberCalls(sf, file, isArc));
        expect(calls.map(describeSite)).toEqual([]);
    });

    it('the detector finds arc calls (guards against a silently broken walk)', () => {
        const sf = fromSource('g.moveTo(0, 0).arc(0, 0, 4, 0, Math.PI).stroke(); g.arcTo(0, 0, 1, 1, 2); g.circle(0, 0, 1);');
        expect(memberCalls(sf, 'inline.ts', isArc)).toHaveLength(2);
    });
});

describe('camera shake has one caller (CLAUDE.md Gotchas: only negative hits (a Stalker touch) shake, never gate unlocks)', () => {
    it('the only `.shake()` call is World\'s onPlayerStung handler', () => {
        const calls = productionFiles().flatMap(({ file, sf }) => memberCalls(sf, file, name => name === 'shake'));
        expect(calls.map(describeSite)).toHaveLength(1);
        const [call] = calls;
        expect(rel(call.file)).toBe('src/core/World.ts');
        let owner: ts.Node | undefined = call.node.parent;
        while (owner && !ts.isPropertyAssignment(owner)) owner = owner.parent;
        expect(owner && ts.isPropertyAssignment(owner) ? owner.name.getText() : null).toBe('onPlayerStung');
    });
});

describe('Stalker AI is deterministic (no Math.random under src/ai/ or in the Stalker entity; seeded RandomGenerator only)', () => {
    const isMathRandom = (name: string, receiver: ts.Expression) => name === 'random' && ts.isIdentifier(receiver) && receiver.text === 'Math';
    const aiFiles = () => productionFiles().filter(({ file }) => rel(file).startsWith('src/ai/') || rel(file) === 'src/entities/Stalker.ts');

    it('no `Math.random()` call in the AI', () => {
        const files = aiFiles();
        expect(files.length).toBeGreaterThan(0);
        expect(files.flatMap(({ file, sf }) => memberCalls(sf, file, isMathRandom)).map(describeSite)).toEqual([]);
    });

    it('the detector finds Math.random and ignores seeded generators', () => {
        const sf = fromSource('const a = Math.random(); const b = rng.random(); const c = this.random();');
        expect(memberCalls(sf, 'inline.ts', isMathRandom)).toHaveLength(1);
    });
});

describe('level code takes managers from LevelContext.services (ARCH-5): no `X.instance` under src/entities/, in Level or CollisionDispatcher', () => {
    /** `Foo.instance` read straight off a class (the singleton pattern), wherever it appears. */
    function instanceReads(sf: ts.SourceFile, file: string): string[] {
        const sites: string[] = [];
        const visit = (node: ts.Node) => {
            if (ts.isPropertyAccessExpression(node) && node.name.text === 'instance'
                && ts.isIdentifier(node.expression) && /^[A-Z]/.test(node.expression.text)) {
                sites.push(`${rel(file)}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${node.getText(sf)}`);
            }
            ts.forEachChild(node, visit);
        };
        visit(sf);
        return sites;
    }
    const LEVEL_CODE = new Set(['src/level/Level.ts', 'src/core/CollisionDispatcher.ts']);
    const levelFiles = () => productionFiles().filter(({ file }) => rel(file).startsWith('src/entities/') || LEVEL_CODE.has(rel(file)));

    it('no singleton `.instance` read in entities, Level or CollisionDispatcher', () => {
        const files = levelFiles();
        expect(files.length).toBeGreaterThan(LEVEL_CODE.size);
        expect(files.flatMap(({ file, sf }) => instanceReads(sf, file))).toEqual([]);
    });

    it('the detector finds singleton reads and ignores look-alikes', () => {
        const sf = fromSource('A.instance.x(); this.instance.y(); a.instance; const instance = 1;');
        expect(instanceReads(sf, 'inline.ts')).toHaveLength(1);
    });
});

describe('no GSAP on a Light outside Light.ts (CLAUDE.md Gotchas: tween `light.tweenables`, inside Light)', () => {
    /** gsap.to / from / fromTo / set / killTweensOf / ..., plus timeline chains (`tl.to(...)`); `.set` only on `gsap` (Map.set). */
    const GSAP_METHODS = new Set(['to', 'from', 'fromTo', 'set', 'killTweensOf', 'getTweensOf', 'quickTo', 'quickSetter', 'isTweening']);
    const TIMELINE_METHODS = new Set(['to', 'from', 'fromTo']);
    const isGsapCall = (name: string, receiver: ts.Expression) =>
        ts.isIdentifier(receiver) && receiver.text === 'gsap' ? GSAP_METHODS.has(name) : TIMELINE_METHODS.has(name);

    /** A segment naming a light: `light`, `lights`, or a `...Light` name (`playerLight`, `dynamicLight`). */
    const LIGHT_SEGMENT = /^(light|lights|[a-z]\w*Light)$/;
    /** True when a tween target (or any element of an array of targets) is a Light or something reached through one. */
    function targetsLight(expr: ts.Expression | undefined): boolean {
        if (!expr) return false;
        if (ts.isArrayLiteralExpression(expr)) return expr.elements.some(e => targetsLight(e as ts.Expression));
        if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isNonNullExpression(expr)) return targetsLight(expr.expression);
        if (ts.isIdentifier(expr)) return LIGHT_SEGMENT.test(expr.text);
        if (ts.isPropertyAccessExpression(expr)) return LIGHT_SEGMENT.test(expr.name.text) || targetsLight(expr.expression);
        if (ts.isElementAccessExpression(expr)) return targetsLight(expr.expression);
        return false;
    }
    const lightTweens = (sf: ts.SourceFile, file: string) =>
        memberCalls(sf, file, isGsapCall).filter(c => targetsLight(c.node.arguments[0]));

    it('no GSAP call outside src/light/Light.ts targets a Light (or its sprite / mask)', () => {
        const calls = productionFiles()
            .filter(({ file }) => rel(file) !== 'src/light/Light.ts')
            .flatMap(({ file, sf }) => lightTweens(sf, file));
        expect(calls.map(describeSite)).toEqual([]);
    });

    it('the detector sees the real GSAP calls (guards against a silently broken walk)', () => {
        const all = productionFiles().flatMap(({ file, sf }) => memberCalls(sf, file, isGsapCall));
        expect(all.length).toBeGreaterThan(15);
        expect(all.some(c => rel(c.file) === 'src/light/Light.ts')).toBe(true);
    });

    it('the detector flags Light targets and ignores look-alikes', () => {
        const bad = fromSource([
            'gsap.to(player.light, { alpha: 0 });',
            'tl.to(this.light.sprite, { alpha: 0 });',
            'gsap.killTweensOf([a, light]);',
            'gsap.fromTo(this.dynamicLight!.mask, {}, {});',
        ].join('\n'));
        expect(lightTweens(bad, 'inline.ts')).toHaveLength(4);
        const fine = fromSource([
            'gsap.to(this.lightsContainer, { alpha: 0 });',
            'gsap.to(this.lightmapSprite, { alpha: 0 });',
            'this.lights.set(light.id, light);',
            'gsap.to(this.state, { wave: 1 });',
        ].join('\n'));
        expect(lightTweens(fine, 'inline.ts')).toEqual([]);
    });
});
