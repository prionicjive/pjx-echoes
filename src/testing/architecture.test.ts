// Architecture guardrails (CLAUDE.md "Tests" + "Architecture"): the pure modules must stay loadable in
// plain Node, and Howler stays behind AudioManager. Mechanical: walks the real runtime import graph.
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
    'movementForce', 'AnimationSlot', 'LightPolygon', 'LidarScan', 'LidarSurface', 'LidarCoverage', 'LidarWavefront', 'ColorMath', 'LevelBlueprint', 'TileKind', 'MapUtils',
    'EntityRegistry', 'EntitySpawn', 'DebugFlags', 'ContactRouting', 'Emitter', 'MenuNav', 'MenuPad', 'KeyEdges', 'ModeSettings', 'HardcoreMask', 'DebugReadout',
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
