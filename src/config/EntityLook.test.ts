import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EntityType } from '../entities/types';
import { EntityLookError, formatLookJson, isConvex, parseEntityLook, toHexColor, toLookFile, type EntityLookFile } from './EntityLook';
import { ENTITY_LOOK_FILES, EntityLooks, parseLookFor } from './EntityLooks';

const minimal = (): EntityLookFile => ({
    sprite: { texture: 'sentry.png', width: 0.5, height: 0.5, tint: '#bb32ff' },
    light: null,
    particleEffect: null,
});

describe('entity look files', () => {
    it('every entity type has a file and it parses', () => {
        expect(Object.keys(ENTITY_LOOK_FILES).sort()).toEqual(Object.values(EntityType).sort());
        for (const type of Object.values(EntityType)) expect(EntityLooks[type].sprite.width).toBeGreaterThan(0);
    });

    it('every look file in src/config/entities/ (game and named looks) parses, and each entity has a default look', () => {
        const dir = path.resolve(__dirname, 'entities');
        const names = fs.readdirSync(dir).filter(n => n.endsWith('.json'));
        for (const type of Object.values(EntityType)) {
            const prefix = type.toLowerCase();
            expect(names, `${prefix}.default.json`).toContain(`${prefix}.default.json`);
            for (const name of names.filter(n => n === `${prefix}.json` || n.startsWith(`${prefix}.`))) {
                expect(() => parseLookFor(type, JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))), name).not.toThrow();
            }
        }
    });

    it('round-trips: parse -> file -> parse is the same look', () => {
        for (const type of Object.values(EntityType)) {
            const file = JSON.parse(formatLookJson(toLookFile(EntityLooks[type])));
            expect(parseLookFor(type, file)).toEqual(EntityLooks[type]);
        }
    });
});

describe('parseEntityLook', () => {
    it('reads hex colours and fills the body defaults (round -> circle, else box)', () => {
        const round = parseEntityLook(minimal(), 'x.json', true);
        expect(round.sprite.color).toBe(0xbb32ff);
        expect(round.light).toBeUndefined();
        expect(round.body).toEqual({ density: 1, friction: 0, restitution: 0, linearDamping: 0, fixedRotation: false,
            shapes: [{ shape: 'circle', radius: 0.25 }] });
        expect(parseEntityLook(minimal(), 'x.json', false).body.shapes).toEqual([{ shape: 'box', width: 0.5, height: 0.5 }]);
    });

    it('keeps several shapes, offsets and polygons', () => {
        const look = parseEntityLook({ ...minimal(), body: { shapes: [
            { shape: 'circle', radius: 0.2, x: 0.1 },
            { shape: 'box', width: 0.4, height: 0.1, angle: 45 },
            { shape: 'polygon', points: [[0, -0.3], [0.3, 0.2], [-0.3, 0.2]] },
        ] } }, 'x.json', true);
        expect(look.body.shapes).toHaveLength(3);
        expect(look.body.shapes[0]).toEqual({ shape: 'circle', radius: 0.2, x: 0.1 });
    });

    it.each([
        ['bad tint', { ...minimal(), sprite: { ...minimal().sprite, tint: 'purple' } }, /sprite.tint/],
        ['zero width', { ...minimal(), sprite: { ...minimal().sprite, width: 0 } }, /sprite.width/],
        ['missing light key', { sprite: minimal().sprite, particleEffect: null }, /light: missing/],
        ['unknown shape', { ...minimal(), body: { shapes: [{ shape: 'star' }] } }, /shapes\[0\].shape/],
        ['concave polygon', { ...minimal(), body: { shapes: [{ shape: 'polygon', points: [[0, 0], [1, 0], [0.2, 0.2], [0, 1]] }] } }, /convex/],
        ['too many points', { ...minimal(), body: { shapes: [{ shape: 'polygon', points: Array.from({ length: 9 }, (_, i) => [Math.cos(i), Math.sin(i)]) }] } }, /3 to 8/],
    ])('rejects %s, naming the field', (_label, raw, message) => {
        expect(() => parseEntityLook(raw, 'x.json', true)).toThrow(EntityLookError);
        expect(() => parseEntityLook(raw, 'x.json', true)).toThrow(message);
    });

    it('rejects a light whose alpha range leaves 0 to 1', () => {
        const light = toLookFile(EntityLooks.Player).light!;
        expect(() => parseEntityLook({ ...minimal(), light: { ...light, baseAlpha: 0.9 } }, 'x.json', true)).toThrow(/baseAlpha/);
    });
});

describe('helpers', () => {
    it('isConvex: either winding, no dents, no zero area', () => {
        const square: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
        expect(isConvex(square)).toBe(true);
        expect(isConvex([...square].reverse())).toBe(true);
        expect(isConvex([[0, 0], [1, 0], [2, 0]])).toBe(false);
        expect(isConvex([[0, 0], [2, 0], [1, 0.5], [2, 2], [0, 2]])).toBe(false);
    });

    it('toHexColor pads to six digits', () => {
        expect(toHexColor(0x0000ff)).toBe('#0000ff');
    });

    it('formatLookJson keeps each point on one line', () => {
        const text = formatLookJson({ ...minimal(), body: { shapes: [{ shape: 'polygon', points: [[0, -0.3], [0.3, 0.2], [-0.3, 0.2]] }] } });
        expect(text).toContain('[0, -0.3],');
        expect(text.endsWith('\n')).toBe(true);
    });
});
