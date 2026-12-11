import { describe, expect, it } from 'vitest';
import { chunkInView, chunkWallTriangles, wallChunkGrid, type WallChunk } from './WallChunks';

function triArea(p: ArrayLike<number>, i: ArrayLike<number>, t: number): number {
    const a = i[t] * 2, b = i[t + 1] * 2, c = i[t + 2] * 2;
    return Math.abs((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1])) / 2;
}

function totalArea(chunks: WallChunk[]): number {
    let s = 0;
    for (const ch of chunks) for (let t = 0; t < ch.indices.length; t += 3) s += triArea(ch.positions, ch.indices, t);
    return s;
}

describe('chunkWallTriangles', () => {
    const grid = wallChunkGrid(0, 0, 100, 100, 25); // 4 x 4 inner cells

    it('keeps a triangle inside one cell whole', () => {
        const chunks = chunkWallTriangles([1, 1, 10, 1, 1, 10], [0, 1, 2], grid);
        expect(chunks).toHaveLength(1);
        expect(Array.from(chunks[0].positions)).toEqual([1, 1, 10, 1, 1, 10]);
        expect(chunks[0]).toMatchObject({ minX: 1, minY: 1, maxX: 10, maxY: 10 });
    });

    it('splits a triangle across cells without losing or adding area', () => {
        const verts = [5, 5, 95, 10, 40, 90];
        const chunks = chunkWallTriangles(verts, [0, 1, 2], grid);
        expect(chunks.length).toBeGreaterThan(4);
        expect(totalArea(chunks)).toBeCloseTo(triArea(verts, [0, 1, 2], 0), 3) // float32 positions;
        for (const ch of chunks) {
            // Every piece stays inside one cell (cells are 25 wide; the last runs open)
            const cellX = Math.floor((ch.minX + 1e-9) / 25);
            expect(ch.maxX).toBeLessThanOrEqual(cellX === 3 ? Infinity : (cellX + 1) * 25 + 1e-9);
        }
    });

    it('puts the padded margin into the open border cells, not a cell per margin square', () => {
        // A rect far bigger than the map (like the wall fill's outer margin), as two triangles
        const verts = [-1000, -1000, 1100, -1000, 1100, 1100, -1000, 1100];
        const chunks = chunkWallTriangles(verts, [0, 1, 2, 0, 2, 3], grid);
        expect(chunks.length).toBeLessThanOrEqual(5 * 5);
        expect(totalArea(chunks)).toBeCloseTo(2100 * 2100, 3);
        const corner = chunks.find(c => c.minX === -1000 && c.minY === -1000);
        expect(corner).toMatchObject({ maxX: 0, maxY: 0 });
    });

    it('gives both cells the same point on a shared grid line', () => {
        // Two triangles sharing the edge (10,10)-(60,40), which crosses x = 25 and x = 50
        const chunks = chunkWallTriangles([10, 10, 60, 40, 60, 10, 10, 40], [0, 1, 2, 0, 3, 1], grid);
        const onLine = new Map<number, Set<number>>();
        for (const ch of chunks) {
            for (let i = 0; i < ch.positions.length; i += 2) {
                const x = ch.positions[i];
                if (x === 25 || x === 50) {
                    if (!onLine.has(x)) onLine.set(x, new Set());
                    onLine.get(x)!.add(ch.positions[i + 1]);
                }
            }
        }
        // On each line: the outer edges (y 10 and 40), the grid corner (y 25) and the one shared crossing, never two
        // near-equal copies of the crossing
        expect([...onLine.get(25)!].sort((a, b) => a - b)).toEqual([10, 19, 25, 40]);
        expect([...onLine.get(50)!].sort((a, b) => a - b)).toEqual([10, 25, 34, 40]);
    });
});

describe('chunkInView', () => {
    const chunk = { minX: 100, minY: 100, maxX: 200, maxY: 200 };
    it('culls a chunk only beyond the margin', () => {
        expect(chunkInView(chunk, 0, 0, 100, 100, 0)).toBe(true); // touching
        expect(chunkInView(chunk, 0, 0, 90, 90, 0)).toBe(false);
        expect(chunkInView(chunk, 0, 0, 90, 90, 10)).toBe(true);
        expect(chunkInView(chunk, 250, 150, 50, 50, 40)).toBe(false);
    });
});
