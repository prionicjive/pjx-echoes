import { describe, expect, it } from 'vitest';
import * as planck from 'planck';
import { PhysicsUtils } from './PhysicsUtils';
import { buildCaveContours } from './CaveContourUtils';
import { Config } from '../config/Config';
import { buildCave } from '../testing/caves';

const OPTS = { tileSize: 1, ...Config.Contour };
const fixture: planck.FixtureOpt = { friction: 0, restitution: 0 };

describe('createChainsBodyFromLoops', () => {
    const { map } = buildCave('physics-chain', 6);
    const geo = buildCaveContours(map, OPTS);
    const rings = PhysicsUtils.loopsToVertexRings(geo.loops);

    it('makes exactly one closed chain fixture per contour loop', () => {
        const world = new planck.World();
        const body = PhysicsUtils.createChainsBodyFromLoops(world, { loops: geo.loops, edgeFixture: fixture });
        let fixtures = 0;
        for (let f = body.getFixtureList(); f; f = f.getNext()) {
            fixtures++;
            const shape = f.getShape() as planck.ChainShape;
            expect(shape.m_isLoop).toBe(true);
        }
        expect(fixtures).toBe(rings.length);
        expect(rings.length).toBe(geo.loops.length);
    });

    it('rings have no duplicate neighbours (incl. the wrap-around) and cover every tessellated edge', () => {
        let verts = 0;
        for (const ring of rings) {
            verts += ring.length;
            for (let i = 0; i < ring.length; i++) {
                const a = ring[i], b = ring[(i + 1) % ring.length];
                expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(1e-6);
            }
        }
        expect(verts).toBe(geo.edges.length); // one vertex per edge in a closed ring
    });

    it('never turns sharper than one arc chord at any vertex (no ghost-vertex snags on rounded corners)', () => {
        const maxTurn = (Math.PI / 2) / Config.Contour.chordsPerQuarter; // 22.5 degrees at defaults
        for (const ring of rings) {
            for (let i = 0; i < ring.length; i++) {
                const p = ring[(i + ring.length - 1) % ring.length], c = ring[i], q = ring[(i + 1) % ring.length];
                const h1 = Math.atan2(c.y - p.y, c.x - p.x), h2 = Math.atan2(q.y - c.y, q.x - c.x);
                let d = Math.abs(h2 - h1);
                if (d > Math.PI) d = 2 * Math.PI - d;
                expect(d).toBeLessThanOrEqual(maxTurn + 1e-6);
            }
        }
    });

    it('wall is always on the right of travel, so every ring is wound consistently with its contour', () => {
        geo.loops.forEach((loop, i) => {
            const ring = rings[i];
            let s = 0;
            for (let k = 0; k < ring.length; k++) {
                const a = ring[k], b = ring[(k + 1) % ring.length];
                s += a.x * b.y - b.x * a.y;
            }
            expect(Math.sign(s / 2)).toBe(Math.sign(loop.signedArea));
        });
    });
});

describe('loopsToVertexRings', () => {
    const loop = (vertices: { x: number; y: number }[]) => ({ pieces: [], vertices, signedArea: 1 });

    it('drops vertices closer than linearSlop to their predecessor, including the wrap-around', () => {
        const rings = PhysicsUtils.loopsToVertexRings([loop([
            { x: 0, y: 0 }, { x: 0.001, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 0, y: 0.001 },
        ])]);
        expect(rings).toHaveLength(1);
        expect(rings[0].map(p => [p.x, p.y])).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
    });

    it('discards rings that collapse below 3 vertices', () => {
        expect(PhysicsUtils.loopsToVertexRings([loop([{ x: 0, y: 0 }, { x: 0.001, y: 0 }, { x: 1, y: 0 }])])).toEqual([]);
    });
});
