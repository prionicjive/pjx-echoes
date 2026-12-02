// Factory-table guardrail: every EntityType has a constructor in `ENTITY_FACTORIES` (level/EntityFactories).
// The module builds PIXI/Planck entities, so its keys are read from the source with the TS AST (as
// configInvariants does for collision masks) instead of importing it. Backs up the mapped type in case it
// is ever loosened to a Partial.
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { EntityType } from '../entities/types';
import { findSourceByName, parseFile } from './sourceGraph';

function factoryKeys(): string[] {
    const sf = parseFile(findSourceByName('EntityFactories'));
    let keys: string[] | null = null;
    const visit = (node: ts.Node) => {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'ENTITY_FACTORIES'
            && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
            keys = node.initializer.properties.map(p => p.name!.getText(sf));
        }
        ts.forEachChild(node, visit);
    };
    visit(sf);
    if (!keys) throw new Error('ENTITY_FACTORIES object literal not found in EntityFactories.ts');
    return keys;
}

describe('entity factory table', () => {
    it('has exactly one factory per EntityType', () => {
        const keys = factoryKeys();
        expect([...keys].sort()).toEqual(Object.values(EntityType).sort());
        expect(new Set(keys).size).toBe(keys.length);
    });
});
