import * as planck from 'planck';
import { Segment } from './types';
import type { ContourLoop } from './CaveContourUtils';

export interface CreateBodyOptions {
    type?: planck.BodyType; // 'static', 'dynamic', etc.
    position?: planck.Vec2;
    angle?: number; // Rotation in radians
    linearDamping?: number;
    fixture: planck.FixtureOpt;
    shape: {
        type: 'box' | 'circle';
        // For box
        width?: number;     // Full width
        height?: number;    // Full height
        // For circle
        radius?: number;    // Alternative to width/height for circles
    };
}

interface CreateLevelEdgesBodyOptions {
    edges: Segment[];
    edgeFixture: planck.FixtureOpt;
}

export class PhysicsUtils {
     /**
     * Creates a Planck body with either a box or circle fixture.
     * Only one of `box` or `circle` should be provided in options.
     */
     static createBody(
        world: planck.World,
        options: CreateBodyOptions
    ): planck.Body {
        if (!options.position) {
            throw new Error('Position is required for body creation');
        }

        const body = world.createBody({
            type: options.type ?? 'static',
            position: options.position,
            angle: options.angle ?? 0,
            linearDamping: options.linearDamping ?? 0
        });

        if (options.shape.type === 'box') {
            if (options.shape.width === undefined || options.shape.height === undefined) {
                throw new Error('Width and height are required for box shape');
            }
            
            // For boxes, we specify half-width and half-height
            const hx = options.shape.width / 2;
            const hy = options.shape.height / 2;
            
            body.createFixture(
                new planck.Box(hx, hy),
                options.fixture
            );
        } else { // circle
            const radius = options.shape.radius ?? 
                          (options.shape.width ? options.shape.width / 2 : 
                          (options.shape.height ? options.shape.height / 2 : 
                          undefined));
            
            if (!radius) {
                throw new Error('Radius or width/height is required for circle shape');
            }
            
            body.createFixture(
                new planck.Circle(radius),
                options.fixture
            );
        }

        return body;
    }

    static createLevelEdgesBody(
        world: planck.World,
        options: CreateLevelEdgesBodyOptions
    ): planck.Body {
        const body = world.createBody();
        options.edges.forEach(edge => {
            body.createFixture(new planck.Edge(edge.a, edge.b), options.edgeFixture);
        });    
        return body;
    }

    /**
     * One closed Planck chain per contour loop. Loops are already ordered, closed and consistently wound
     * (wall on the right), so no segment re-grouping is needed (an O(n^2) segment search does not scale
     * to the 5x denser rounded contours). Vertices are the loop's piece start points; Planck
     * closes the ring and adds ghost-vertex smoothing at each joint.
     */
    static createChainsBodyFromLoops(
        world: planck.World,
        options: { loops: ContourLoop[]; edgeFixture: planck.FixtureOpt }
    ): planck.Body {
        const body = world.createBody();
        for (const vertices of PhysicsUtils.loopsToVertexRings(options.loops)) {
            body.createFixture(planck.Chain(vertices, true), options.edgeFixture);
        }
        return body;
    }

    /**
     * Ring vertices per loop, dropping any vertex closer than Planck's linearSlop to its predecessor (or, for the
     * last one, to the first): Planck asserts on shorter chain edges. Contours at default tuning never hit this.
     */
    static loopsToVertexRings(loops: ContourLoop[]): planck.Vec2[][] {
        const minDistSq = planck.Settings.linearSlop * planck.Settings.linearSlop;
        const rings: planck.Vec2[][] = [];
        for (const loop of loops) {
            const ring: planck.Vec2[] = [];
            for (const p of loop.vertices) {
                const last = ring[ring.length - 1];
                if (last && (p.x - last.x) ** 2 + (p.y - last.y) ** 2 < minDistSq) continue;
                ring.push(new planck.Vec2(p.x, p.y));
            }
            while (ring.length > 1) {
                const first = ring[0], last = ring[ring.length - 1];
                if ((first.x - last.x) ** 2 + (first.y - last.y) ** 2 >= minDistSq) break;
                ring.pop();
            }
            if (ring.length >= 3) rings.push(ring);
        }
        return rings;
    }

    static calculateForceVector(startPos: planck.Vec2, endPos: planck.Vec2, forceFactor: number = 1): planck.Vec2 {
        const normalizedVec = this.normalizeVector(new planck.Vec2(
            endPos.x - startPos.x, 
            endPos.y - startPos.y
        ));

        return new planck.Vec2(normalizedVec.x * forceFactor, normalizedVec.y * forceFactor);
    }

    static normalizeVector(vec: planck.Vec2): planck.Vec2 {
        const length = Math.hypot(vec.x, vec.y);
        if (length === 0) return new planck.Vec2(0, 0);
        return new planck.Vec2(vec.x / length, vec.y / length);
    }

    static randomUnitVector(minAngleFromAxis: number = 0.17): planck.Vec2 {
        // minAngleFromAxis in radians, default is about 10 degrees (Roughly .17 radians)
        // Ensures vector is not too close to horizontal or vertical axes
        while (true) {
            const angle = Math.random() * 2 * Math.PI;
            const angleMod = angle % (Math.PI / 2);
            if (
                angleMod > minAngleFromAxis &&
                angleMod < (Math.PI / 2) - minAngleFromAxis
            ) {
                return new planck.Vec2(Math.cos(angle), Math.sin(angle));
            }
            // Otherwise, re-roll!
        }
    }
}
