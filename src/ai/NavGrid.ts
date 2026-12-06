// Pure nav grid over a cave `TileMap` for enemy pursuit (the Stalker). No PIXI / Planck / DOM.
//
// - Walls come from `isSolid()` only; out of bounds counts as wall (procgen border tiles can be open).
// - `fieldTo(target)` is a breadth-first distance field (tile steps, -1 = unreachable), 8-connected without corner
//   cutting: a diagonal step needs both orthogonal neighbours open, so a body never squeezes between two walls
//   that only touch at a corner. Fields are cached per (target tile, version) in a small LRU whose arrays are
//   recycled, and every Stalker chasing the same tile shares one field.
// - Gate tiles are open in the map but blocked by static bodies: `blockGroup` / `unblockGroup` mirror them and bump
//   `version`, which invalidates the cached fields.
// - `steerTarget` follows the field a few tiles ahead and returns the farthest tile centre in a clear straight line
//   (gate-aware tile walk, plus optional wall rays at ±clearance against the rounded contour), so a body cuts
//   corners smoothly but never aims through rock.
import type { GridRayHit } from '../utils/SpatialGrid';
import { isSolid, type TileMap } from '../utils/TileKind';
import type { Point } from '../utils/types';

/** What `NavGrid` needs from the contour walls (`SpatialGrid` satisfies it). */
export interface WallRaycaster {
    raycast(ox: number, oy: number, dx: number, dy: number, maxT: number, out?: GridRayHit): GridRayHit | null;
}

/** The queries a pursuit strategy makes (`NavGrid` implements it; tests can fake it). */
export interface NavPath {
    /**
     * Where to steer now to reach the point (tx, ty) from (x, y), meters: the target itself when it is in a clear
     * line, else the farthest of the next `lookAhead` path tile centres that is. False when the target is unreachable.
     */
    steerTarget(x: number, y: number, tx: number, ty: number, lookAhead: number, out: Point): boolean;
    /** A random open tile centre within `radius` tiles of (x, y), from the injected `random`. False if none was found. */
    randomOpenNear(x: number, y: number, radius: number, random: () => number, out: Point): boolean;
}

export interface NavGridOptions {
    /** Contour walls for `lineClear`'s ray checks (null = tile walk only). */
    walls?: WallRaycaster | null;
    /** Half-width (meters) of the side rays `lineClear` casts next to the centre ray. */
    clearance?: number;
    /** Distance fields kept (LRU). */
    cacheSize?: number;
}

/** 8 neighbours: orthogonal first, then diagonals (also the tie-break order). */
const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const UNREACHABLE = -1;
/** A corner crossing in `lineClear`'s tile walk: both boundaries reached within this (fraction of the line). */
const CORNER_EPS = 1e-9;
const RANDOM_TRIES = 8;

interface CachedField { root: number; version: number; field: Int32Array }

export class NavGrid implements NavPath {
    readonly width: number;
    readonly height: number;
    /** 1 = walkable (open in the map and not under a blocked gate). */
    private readonly open: Uint8Array;
    private readonly solid: Uint8Array;
    /** How many blocked groups cover each tile (groups may overlap). */
    private readonly blockCount: Uint8Array;
    private readonly groups = new Map<number, number[]>();
    private readonly queue: Int32Array;
    /** LRU, most recently used last. */
    private readonly cache: CachedField[] = [];
    private readonly cacheSize: number;
    private readonly walls: WallRaycaster | null;
    private readonly clearance: number;
    private readonly rayHit: GridRayHit = { t: 0, index: 0 };
    private _version = 0;
    private _bfsCount = 0;

    constructor(map: TileMap, options: NavGridOptions = {}) {
        this.height = map.length;
        this.width = this.height > 0 ? map[0].length : 0;
        const n = this.width * this.height;
        this.open = new Uint8Array(n);
        this.solid = new Uint8Array(n);
        this.blockCount = new Uint8Array(n);
        this.queue = new Int32Array(Math.max(1, n));
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                const i = y * this.width + x;
                this.solid[i] = isSolid(map[y][x]) ? 1 : 0;
                this.open[i] = this.solid[i] ? 0 : 1;
            }
        }
        this.walls = options.walls ?? null;
        this.clearance = options.clearance ?? 0;
        this.cacheSize = Math.max(1, options.cacheSize ?? 4);
    }

    /** Bumped whenever a gate group is blocked or unblocked (cached fields of older versions are stale). */
    get version(): number {
        return this._version;
    }

    /** Distance fields computed so far (cache hits don't count): tests and `?debug`. */
    get bfsCount(): number {
        return this._bfsCount;
    }

    /** True for an in-bounds tile that is open in the map and not under a blocked gate. */
    isOpen(tx: number, ty: number): boolean {
        return tx >= 0 && ty >= 0 && tx < this.width && ty < this.height && this.open[ty * this.width + tx] === 1;
    }

    /** Marks a gate group's tiles as blocked (tile coordinates; out-of-bounds tiles are ignored). Replaces a group of the same id. */
    blockGroup(id: number, tiles: readonly Readonly<Point>[]): void {
        this.unblockGroup(id);
        const indices: number[] = [];
        for (const t of tiles) {
            const tx = Math.floor(t.x), ty = Math.floor(t.y);
            if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) continue;
            const i = ty * this.width + tx;
            indices.push(i);
            this.blockCount[i]++;
            this.open[i] = 0;
        }
        this.groups.set(id, indices);
        this._version++;
    }

    /** Opens a blocked group again (its switch was pressed). False when no such group is blocked. */
    unblockGroup(id: number): boolean {
        const indices = this.groups.get(id);
        if (!indices) return false;
        for (const i of indices) {
            this.blockCount[i]--;
            if (this.blockCount[i] === 0 && !this.solid[i]) this.open[i] = 1;
        }
        this.groups.delete(id);
        this._version++;
        return true;
    }

    /**
     * Tile steps from every tile to the target tile (-1 = unreachable), row-major like the map. A blocked or solid
     * target roots the field at its first open neighbour. Null when the target is out of bounds or walled in.
     * The array belongs to the cache: read it now, never keep it (a later call may recycle it).
     */
    fieldTo(tx: number, ty: number): Int32Array | null {
        const root = this.rootFor(tx, ty);
        if (root < 0) return null;

        const cache = this.cache;
        for (let c = 0; c < cache.length; c++) {
            const entry = cache[c];
            if (entry.root === root && entry.version === this._version) {
                if (c !== cache.length - 1) {
                    cache.splice(c, 1);
                    cache.push(entry);
                }
                return entry.field;
            }
        }

        let entry: CachedField;
        if (cache.length < this.cacheSize) {
            entry = { root, version: this._version, field: new Int32Array(this.width * this.height) };
        } else {
            entry = cache.shift()!;
            entry.root = root;
            entry.version = this._version;
        }
        cache.push(entry);
        this.bfs(root, entry.field);
        return entry.field;
    }

    /**
     * True when a body can travel straight from a to b (meters): every tile the line crosses is walkable (at an exact
     * corner crossing both side tiles must be), and with walls set, the centre ray and two side rays at ±clearance
     * hit no contour wall. The start tile itself is not checked (the body is already there).
     */
    lineClear(ax: number, ay: number, bx: number, by: number): boolean {
        if (!this.tileWalkClear(ax, ay, bx, by)) return false;
        const walls = this.walls;
        if (!walls) return true;

        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len === 0) return true;
        const ux = dx / len, uy = dy / len;
        if (walls.raycast(ax, ay, ux, uy, len, this.rayHit)) return false;
        const c = this.clearance;
        if (c <= 0) return true;
        const px = -uy * c, py = ux * c;
        if (walls.raycast(ax + px, ay + py, ux, uy, len, this.rayHit)) return false;
        return walls.raycast(ax - px, ay - py, ux, uy, len, this.rayHit) === null;
    }

    steerTarget(x: number, y: number, tx: number, ty: number, lookAhead: number, out: Point): boolean {
        const gx = Math.floor(tx), gy = Math.floor(ty);
        let sx = Math.floor(x), sy = Math.floor(y);
        if ((sx === gx && sy === gy) || this.lineClear(x, y, tx, ty)) {
            out.x = tx;
            out.y = ty;
            return true;
        }

        const field = this.fieldTo(gx, gy);
        if (!field) return false;
        const w = this.width;

        // Start tile: our own, or (when it reads as blocked / unreachable, e.g. a body overlapping a gate tile) the
        // best open neighbour, orthogonal ones first (a diagonal would scrape the corner we are stuck against).
        if (!this.isOpen(sx, sy) || field[sy * w + sx] === UNREACHABLE) {
            let best = -1, bestD = Infinity;
            for (let d = 0; d < 8; d++) {
                if (d === 4 && best >= 0) break;
                const nx = sx + DX[d], ny = sy + DY[d];
                if (!this.isOpen(nx, ny)) continue;
                const v = field[ny * w + nx];
                if (v !== UNREACHABLE && v < bestD) { bestD = v; best = d; }
            }
            if (best < 0) return false;
            sx += DX[best];
            sy += DY[best];
            // Moving to that neighbour is the first step
            out.x = sx + 0.5;
            out.y = sy + 0.5;
            if (field[sy * w + sx] === 0) { out.x = tx; out.y = ty; }
            return true;
        }

        // Descend the field; aim at the farthest path tile centre in a clear line (always at least one step)
        let cx = sx, cy = sy;
        let aimX = NaN, aimY = NaN;
        for (let i = 0; i < Math.max(1, lookAhead); i++) {
            const here = field[cy * w + cx];
            if (here <= 0) break;
            const next = this.downhill(field, cx, cy, here, tx, ty);
            if (next < 0) break;
            cx += DX[next];
            cy += DY[next];
            const reachedTarget = field[cy * w + cx] === 0;
            const px = reachedTarget ? tx : cx + 0.5;
            const py = reachedTarget ? ty : cy + 0.5;
            if (Number.isNaN(aimX)) {
                aimX = px; aimY = py;
            } else if (this.lineClear(x, y, px, py)) {
                aimX = px; aimY = py;
            } else {
                break;
            }
            if (reachedTarget) break;
        }
        if (Number.isNaN(aimX)) return false;
        out.x = aimX;
        out.y = aimY;
        return true;
    }

    randomOpenNear(x: number, y: number, radius: number, random: () => number, out: Point): boolean {
        const ox = Math.floor(x), oy = Math.floor(y);
        const r = Math.max(0, Math.floor(radius));
        for (let i = 0; i < RANDOM_TRIES; i++) {
            const tx = ox + Math.round((random() * 2 - 1) * r);
            const ty = oy + Math.round((random() * 2 - 1) * r);
            if (this.isOpen(tx, ty)) {
                out.x = tx + 0.5;
                out.y = ty + 0.5;
                return true;
            }
        }
        return false;
    }

    /** Tile index the field for (tx, ty) is rooted at, or -1. */
    private rootFor(tx: number, ty: number): number {
        if (tx < 0 || ty < 0 || tx >= this.width || ty >= this.height) return -1;
        if (this.isOpen(tx, ty)) return ty * this.width + tx;
        for (let d = 0; d < 8; d++) {
            const nx = tx + DX[d], ny = ty + DY[d];
            if (this.isOpen(nx, ny)) return ny * this.width + nx;
        }
        return -1;
    }

    /** True when the 8-neighbour step d from (x, y) is walkable (diagonals need both orthogonal tiles open). */
    private canStep(x: number, y: number, d: number): boolean {
        const nx = x + DX[d], ny = y + DY[d];
        if (!this.isOpen(nx, ny)) return false;
        return d < 4 || (this.isOpen(x + DX[d], y) && this.isOpen(x, y + DY[d]));
    }

    private bfs(root: number, field: Int32Array): void {
        field.fill(UNREACHABLE);
        const w = this.width;
        const queue = this.queue;
        let head = 0, tail = 0;
        field[root] = 0;
        queue[tail++] = root;
        while (head < tail) {
            const i = queue[head++];
            const x = i % w, y = (i - x) / w;
            const next = field[i] + 1;
            for (let d = 0; d < 8; d++) {
                if (!this.canStep(x, y, d)) continue;
                const n = (y + DY[d]) * w + (x + DX[d]);
                if (field[n] !== UNREACHABLE) continue;
                field[n] = next;
                queue[tail++] = n;
            }
        }
        this._bfsCount++;
    }

    /** The neighbour step one closer to the root, ties to the tile centre nearest (tx, ty), then step order. -1 if none. */
    private downhill(field: Int32Array, x: number, y: number, here: number, tx: number, ty: number): number {
        let best = -1, bestDist = Infinity;
        for (let d = 0; d < 8; d++) {
            if (!this.canStep(x, y, d)) continue;
            const nx = x + DX[d], ny = y + DY[d];
            if (field[ny * this.width + nx] !== here - 1) continue;
            const ex = nx + 0.5 - tx, ey = ny + 0.5 - ty;
            const dist = ex * ex + ey * ey;
            if (dist < bestDist) { bestDist = dist; best = d; }
        }
        return best;
    }

    /** Amanatides-Woo walk over the tiles from a to b; exact corner crossings check both side tiles. */
    private tileWalkClear(ax: number, ay: number, bx: number, by: number): boolean {
        let tx = Math.floor(ax), ty = Math.floor(ay);
        const ex = Math.floor(bx), ey = Math.floor(by);
        const dx = bx - ax, dy = by - ay;
        const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
        const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
        const tDeltaX = stepX !== 0 ? 1 / Math.abs(dx) : Infinity;
        const tDeltaY = stepY !== 0 ? 1 / Math.abs(dy) : Infinity;
        let tMaxX = stepX > 0 ? (tx + 1 - ax) / dx : stepX < 0 ? (ax - tx) / -dx : Infinity;
        let tMaxY = stepY > 0 ? (ty + 1 - ay) / dy : stepY < 0 ? (ay - ty) / -dy : Infinity;

        let budget = Math.abs(ex - tx) + Math.abs(ey - ty) + 2;
        while ((tx !== ex || ty !== ey) && budget-- > 0) {
            if (Math.abs(tMaxX - tMaxY) <= CORNER_EPS) {
                if (!this.isOpen(tx + stepX, ty) || !this.isOpen(tx, ty + stepY)) return false;
                tx += stepX; ty += stepY;
                tMaxX += tDeltaX; tMaxY += tDeltaY;
            } else if (tMaxX < tMaxY) {
                tx += stepX;
                tMaxX += tDeltaX;
            } else {
                ty += stepY;
                tMaxY += tDeltaY;
            }
            if (!this.isOpen(tx, ty)) return false;
        }
        return true;
    }
}
