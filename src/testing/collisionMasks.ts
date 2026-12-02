// Test-only: collision filter bits read from source with the TS AST. EntitiesConfig pulls in pixi.js at
// runtime (via ParticleEffectsConfig) and the wall fixture lives in Level.createLevelEdges, so neither is
// imported. Used by configInvariants (mask symmetry) and ContactRouting (every collidable pair is routed).
import ts from 'typescript';
import { Config } from '../config/Config';
import { BodyType } from '../entities/types';
import { findSourceByName, parseFile } from './sourceGraph';

export interface Fixture { name: string; bodyType: BodyType; category: number; mask: number }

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
                    bodyType: name as BodyType,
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
                        bodyType: BodyType.Edges,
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

/** Every fixture that takes part in contacts: the entity presets plus the cave wall. */
export function collisionFixtures(): Fixture[] {
    return [...entityFixtures(), wallFixture()];
}

/**
 * Unordered body-type pairs whose filters let them touch: (a.mask & b.category) && (b.mask & a.category),
 * including a type with itself. Each pair is `[a, b]` with a <= b (string order); keys are `a|b`.
 */
export function collidablePairs(): Map<string, [BodyType, BodyType]> {
    const fixtures = collisionFixtures();
    const pairs = new Map<string, [BodyType, BodyType]>();
    for (const a of fixtures) {
        for (const b of fixtures) {
            if ((a.mask & b.category) === 0 || (b.mask & a.category) === 0) continue;
            const [x, y] = a.bodyType <= b.bodyType ? [a.bodyType, b.bodyType] : [b.bodyType, a.bodyType];
            pairs.set(`${x}|${y}`, [x, y]);
        }
    }
    return pairs;
}
