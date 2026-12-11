// Planck shapes from entity look shapes (#191): built, not stepped.
import * as planck from 'planck';
import { describe, expect, it } from 'vitest';
import { PhysicsUtils, toPlanckShape } from './PhysicsUtils';

describe('toPlanckShape', () => {
    it('circle keeps its radius and offset', () => {
        const c = toPlanckShape({ shape: 'circle', radius: 0.3, x: 0.1, y: -0.2 }) as planck.CircleShape;
        expect(c.getRadius()).toBeCloseTo(0.3);
        expect(c.getCenter().x).toBeCloseTo(0.1);
        expect(c.getCenter().y).toBeCloseTo(-0.2);
    });

    it('box is half extents, offset and turned by degrees', () => {
        const b = toPlanckShape({ shape: 'box', width: 2, height: 1, angle: 90 }) as planck.PolygonShape;
        const xs = b.m_vertices.map(v => Math.abs(v.x)), ys = b.m_vertices.map(v => Math.abs(v.y));
        expect(Math.max(...xs)).toBeCloseTo(0.5);
        expect(Math.max(...ys)).toBeCloseTo(1);
    });

    it('polygon keeps its points (either winding)', () => {
        const p = toPlanckShape({ shape: 'polygon', points: [[0, -0.3], [-0.3, 0.2], [0.3, 0.2]] }) as planck.PolygonShape;
        expect(p.m_vertices).toHaveLength(3);
    });
});

describe('PhysicsUtils.createBody', () => {
    it('makes one fixture per shape, sharing the material and filter', () => {
        const world = new planck.World();
        const body = PhysicsUtils.createBody(world, {
            type: 'dynamic',
            position: new planck.Vec2(1, 2),
            fixedRotation: true,
            fixture: { density: 1, restitution: 0.5, filterCategoryBits: 0x4 },
            shapes: [{ shape: 'circle', radius: 0.2 }, { shape: 'box', width: 0.4, height: 0.4, x: 0.3 }],
        });
        const fixtures: planck.Fixture[] = [];
        for (let f = body.getFixtureList(); f; f = f.getNext()) fixtures.push(f);
        expect(fixtures).toHaveLength(2);
        expect(fixtures.every(f => f.getRestitution() === 0.5 && f.getFilterCategoryBits() === 0x4)).toBe(true);
        expect(body.isFixedRotation()).toBe(true);
    });
});
