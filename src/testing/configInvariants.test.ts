// Config-invariant guardrails: rules that CLAUDE.md / docs state in prose, pinned mechanically.
// Pure Node. EntitiesConfig pulls in pixi.js at runtime (via ParticleEffectsConfig), so collision
// masks are read from its source text with the TS AST instead of importing it.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { AudioConfig } from '../config/AudioConfig';
import { Config } from '../config/Config';
import { FiltersConfig } from '../config/FiltersConfig';
import { DepthScalingConfig } from '../config/ProcGenLevelsConfig';
import { SkinsConfig } from '../config/SkinsConfig';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import { findSourceByName, listSourceFiles, parseFile, rel } from './sourceGraph';

describe('filters', () => {
    it('no config sets a filter resolution other than 1', () => {
        const bad: string[] = [];
        const walk = (value: unknown, at: string) => {
            if (!value || typeof value !== 'object') return;
            for (const [key, v] of Object.entries(value)) {
                if (key === 'resolution' && v !== 1) bad.push(`${at}.${key} = ${String(v)}`);
                walk(v, `${at}.${key}`);
            }
        };
        walk(FiltersConfig, 'FiltersConfig');
        walk(SkinsConfig, 'SkinsConfig');
        expect(bad).toEqual([]);
    });

    it('no source code lowers `resolution` below 1 or enables autoDensity (canvas stays DPR 1)', () => {
        const bad: string[] = [];
        for (const file of listSourceFiles()) {
            const sf = parseFile(file);
            const visit = (node: ts.Node) => {
                const where = () => `${rel(file)}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
                if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) {
                    if (node.name.text === 'resolution' && !(ts.isNumericLiteral(node.initializer) && node.initializer.text === '1')) {
                        bad.push(`${where()} sets resolution to \`${node.initializer.getText(sf)}\` (must be literally 1)`);
                    }
                    if (node.name.text === 'autoDensity') bad.push(`${where()} sets autoDensity (canvas is DPR 1 on purpose)`);
                }
                if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
                    && ts.isPropertyAccessExpression(node.left) && node.left.name.text === 'resolution'
                    && !(ts.isNumericLiteral(node.right) && node.right.text === '1')) {
                    bad.push(`${where()} assigns .resolution = \`${node.right.getText(sf)}\` (must be literally 1)`);
                }
                ts.forEachChild(node, visit);
            };
            visit(sf);
        }
        expect(bad).toEqual([]);
    });

    it('Kawase bloom kernels (full and half resolution) are contiguous integers starting at 0', () => {
        for (const kernels of [FiltersConfig.bloom.kernels, FiltersConfig.bloom.halfKernels] as (readonly number[])[]) {
            expect(kernels.length).toBeGreaterThan(0);
            expect(kernels).toEqual(kernels.map((_, i) => i));
        }
    });

    it('CRT noise stays <= 0.1 in the base config and every skin preset (darks stay crisp)', () => {
        expect(FiltersConfig.crt.noise).toBeLessThanOrEqual(0.1);
        for (const skin of SkinsConfig.presets) {
            expect(skin.crt.noise, `skin "${skin.id}"`).toBeLessThanOrEqual(0.1);
        }
    });
});

describe('audio', () => {
    it('.mp3 is first in every Howler src list (Howler never falls back on a 404)', () => {
        const lists: [string, readonly string[]][] = [
            ...Object.entries(AudioConfig.sfx).map(([name, def]) => [`sfx.${name}`, def.src] as [string, readonly string[]]),
            ['music.main', AudioConfig.music.main.src],
        ];
        expect(lists.length).toBeGreaterThan(1);
        for (const [name, src] of lists) {
            expect(src.length, name).toBeGreaterThan(0);
            expect(src[0], name).toMatch(/\.mp3$/);
        }
    });
});

// ---- skin colors vs entity colors (CIELAB, CIE76) ----------------------------------------------

type Lab = [number, number, number];

function hexToLab(hex: number): Lab {
    const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const r = lin(((hex >> 16) & 255) / 255), g = lin(((hex >> 8) & 255) / 255), b = lin((hex & 255) / 255);
    // sRGB -> XYZ (D65), normalised by the D65 white point
    const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
    const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
    const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
    const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
    return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const deltaE = (a: number, b: number): number => {
    const [l1, a1, b1] = hexToLab(a), [l2, a2, b2] = hexToLab(b);
    return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
};

const MIN_DELTA_E = 30;

describe('skin colors stay distinct from entity colors', () => {
    const entityColors: Record<string, number> = {
        Torch: Config.Torch.color,
        Anti: Config.Anti.color,
        Sentry: Config.Sentry.color,
        Switch: Config.Switch.color,
        Gate: Config.Gate.color,
        Exit: Config.Exit.color,
    };

    // Measured exceptions (CLAUDE.md allows "or a clear hue gap"). Format: `<skin id>.<field> vs <entity>`.
    // Keep empty unless a real pair is justified; the test fails if an entry is no longer needed.
    const KNOWN_EXCEPTIONS: Record<string, string> = {};

    it('sanity: the Lab conversion matches known values', () => {
        const white = hexToLab(0xffffff), black = hexToLab(0x000000);
        white.forEach((v, i) => expect(v).toBeCloseTo([100, 0, 0][i], 0));
        black.forEach(v => expect(v).toBeCloseTo(0, 0));
        expect(deltaE(0x000000, 0xffffff)).toBeCloseTo(100, 0);
    });

    it(`ball, light start and trail start keep CIELAB ΔE >= ${MIN_DELTA_E} from every entity color`, () => {
        const failures: string[] = [];
        const usedExceptions = new Set<string>();
        for (const skin of SkinsConfig.presets) {
            const fields = { ballColor: skin.ballColor, lightStart: skin.lightStart, trailStart: skin.trailStart };
            for (const [field, color] of Object.entries(fields)) {
                for (const [entity, entityColor] of Object.entries(entityColors)) {
                    const de = deltaE(color, entityColor);
                    if (de >= MIN_DELTA_E) continue;
                    const key = `${skin.id}.${field} vs ${entity}`;
                    if (key in KNOWN_EXCEPTIONS) usedExceptions.add(key);
                    else failures.push(`${key}: ΔE ${de.toFixed(1)} < ${MIN_DELTA_E}`);
                }
            }
        }
        expect(failures).toEqual([]);
        expect([...usedExceptions].sort()).toEqual(Object.keys(KNOWN_EXCEPTIONS).sort());
    });
});

// ---- collision mask symmetry --------------------------------------------------------------------

interface Fixture { name: string; category: number; mask: number }

/** `a | b | c` of `...categoryX` property accesses -> bit values resolved from Config.Physics.Collision. */
function bitsOf(expr: ts.Expression | undefined, label: string): number {
    if (!expr) throw new Error(`${label}: missing filter bits`);
    const collision = Config.Physics.Collision as Record<string, number>;
    let bits = 0;
    const visit = (n: ts.Node) => {
        if (ts.isPropertyAccessExpression(n) && n.name.text.startsWith('category')) {
            const value = collision[n.name.text];
            if (typeof value !== 'number') throw new Error(`${label}: unknown collision category ${n.name.text}`);
            bits |= value;
            return;
        }
        ts.forEachChild(n, visit);
    };
    visit(expr);
    return bits;
}

const initializerOf = (obj: ts.ObjectLiteralExpression, key: string): ts.Expression | undefined =>
    obj.properties.find((p): p is ts.PropertyAssignment =>
        ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === key)?.initializer;

function entityFixtures(): Fixture[] {
    const sf = parseFile(findSourceByName('EntitiesConfig'));
    const fixtures: Fixture[] = [];
    const visit = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'EntitiesConfig'
            && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
            for (const prop of node.initializer.properties) {
                if (!ts.isPropertyAssignment(prop) || !ts.isObjectLiteralExpression(prop.initializer)) continue;
                const body = initializerOf(prop.initializer, 'body');
                const fixture = body && ts.isObjectLiteralExpression(body) ? initializerOf(body, 'fixture') : undefined;
                if (!fixture || !ts.isObjectLiteralExpression(fixture)) continue;
                const name = prop.name.getText(sf);
                fixtures.push({
                    name,
                    category: bitsOf(initializerOf(fixture, 'filterCategoryBits'), name),
                    mask: bitsOf(initializerOf(fixture, 'filterMaskBits'), name),
                });
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    return fixtures;
}

/** The cave wall fixture lives in Level.createLevelEdges, not in EntitiesConfig. */
function wallFixture(): Fixture {
    const sf = parseFile(findSourceByName('Level'));
    let found: Fixture | null = null;
    const visit = (node: ts.Node) => {
        if (ts.isMethodDeclaration(node) && node.name.getText(sf) === 'createLevelEdges') {
            const inner = (n: ts.Node) => {
                if (ts.isObjectLiteralExpression(n) && initializerOf(n, 'filterCategoryBits')) {
                    found = {
                        name: 'Wall (Level.createLevelEdges)',
                        category: bitsOf(initializerOf(n, 'filterCategoryBits'), 'Wall'),
                        mask: bitsOf(initializerOf(n, 'filterMaskBits'), 'Wall'),
                    };
                    return;
                }
                ts.forEachChild(n, inner);
            };
            inner(node);
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    if (!found) throw new Error('Wall fixture (Level.createLevelEdges) not found; update this guardrail if it moved');
    return found;
}

describe('collision masks', () => {
    const categories = Object.entries(Config.Physics.Collision as Record<string, number>).filter(([k]) => k.startsWith('category'));

    it('every category is a distinct single bit', () => {
        const seen = new Set<number>();
        for (const [name, value] of categories) {
            expect(Number.isInteger(Math.log2(value)), `${name} must be a power of two`).toBe(true);
            expect(seen.has(value), `${name} duplicates another category`).toBe(false);
            seen.add(value);
        }
    });

    const fixtures = [...entityFixtures(), wallFixture()];

    it('finds the expected fixtures (guards against a silently empty parse)', () => {
        const names = fixtures.map(f => f.name);
        for (const expected of ['Sentry', 'Player', 'Anti', 'Torch', 'Exit', 'Gate', 'Switch', 'Wall (Level.createLevelEdges)']) {
            expect(names).toContain(expected);
        }
        for (const f of fixtures) {
            expect(f.category, `${f.name} category`).not.toBe(0);
            expect(Number.isInteger(Math.log2(f.category)), `${f.name} has exactly one category bit`).toBe(true);
        }
    });

    it('masks are symmetric: if A collides with B then B collides with A', () => {
        const asymmetric: string[] = [];
        for (const a of fixtures) {
            for (const b of fixtures) {
                if ((a.mask & b.category) !== 0 && (b.mask & a.category) === 0) {
                    asymmetric.push(`${a.name} lists ${b.name} in its mask, but ${b.name} does not list ${a.name} (contact never fires)`);
                }
            }
        }
        expect(asymmetric).toEqual([]);
    });
});

// ---- light budget --------------------------------------------------------------------------------

describe('light budget', () => {
    it('Depths 1-10 stay within maxTotalLights', () => {
        for (let depth = 1; depth <= 10; depth++) {
            const { summary } = resolveProcGenForDepth(depth);
            expect(summary.totalLights, `depth ${depth}`).toBeLessThanOrEqual(DepthScalingConfig.maxTotalLights);
        }
    });
});
