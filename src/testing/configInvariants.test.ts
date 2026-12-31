// Config-invariant guardrails: rules that CLAUDE.md / docs state in prose, pinned mechanically.
// Pure Node. Collision masks are read from source with the TS AST (testing/collisionMasks).
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { AudioConfig } from '../config/AudioConfig';
import { Config } from '../config/Config';
import { DebugConfig } from '../config/DebugConfig';
import { FiltersConfig } from '../config/FiltersConfig';
import { HardcoreConfig } from '../config/HardcoreConfig';
import { LidarConfig } from '../config/LidarConfig';
import { EntityLooks } from '../config/EntityLooks';
import { PhysicsConfig } from '../config/PhysicsConfig';
import { DepthScalingConfig } from '../config/ProcGenLevelsConfig';
import { SkinsConfig } from '../config/SkinsConfig';
import { DEFAULT_MODE_SETTINGS } from '../storage/ModeSettings';
import { parseAphorisms } from '../core/Aphorisms';
import { LIGHT_OUT_RADIUS } from '../light/LightHealth';
import { tintForBand } from '../light/DepthTint';
import { resolveProcGenForDepth } from '../utils/DepthScaling';
import { collisionFixtures } from './collisionMasks';
import { listSourceFiles, parseFile, rel } from './sourceGraph';

describe('debug defaults', () => {
    it('DebugConfig is frozen and is the normal-play look (also what generate:og captures)', () => {
        expect(Object.isFrozen(DebugConfig)).toBe(true);
        expect(Config.Debug).toBe(DebugConfig);
        const { showMapReveal, motes, moteWaves, ...off } = DebugConfig;
        expect([showMapReveal, motes, moteWaves]).toEqual([true, true, true]);
        expect(Object.values(off).every(v => v === false)).toBe(true);
    });
});

describe('Masked play soft mask', () => {
    it('fade window (fractions of the player light peak) is ordered and keeps the inner half opaque', () => {
        const { maskFadeStart, maskFadeEnd } = HardcoreConfig;
        expect(Object.isFrozen(HardcoreConfig)).toBe(true);
        expect(Config.Hardcore).toBe(HardcoreConfig);
        expect(maskFadeStart).toBeGreaterThan(0);
        expect(maskFadeStart).toBeLessThan(maskFadeEnd);
        // Normalised brightness is 1 - d / r: opaque at least out to half the radius (behaviour: HardcoreMask.test.ts)
        expect(maskFadeEnd).toBeLessThanOrEqual(0.5);
    });

    it('starts every cave zoomed in, inside the normal zoom range', () => {
        const { minZoom, maxZoom, defaultZoom } = Config.Camera.Zoom;
        expect(HardcoreConfig.startZoom).toBeGreaterThan(defaultZoom);
        expect(HardcoreConfig.startZoom).toBeGreaterThanOrEqual(minZoom);
        expect(HardcoreConfig.startZoom).toBeLessThanOrEqual(maxZoom);
    });
});

describe('Modes drawer rows', () => {
    const { rows, scrimCenterAlpha, scrimEdgeAlpha, panelDimAlpha } = Config.Intro.modes;

    it('one row per persisted ModeSettings flag, no duplicates, Full Sight first', () => {
        const keys = rows.map(row => row.key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const key of keys) expect(Object.keys(DEFAULT_MODE_SETTINGS)).toContain(key);
        expect(keys[0]).toBe('unmasked');
    });

    it('every row has a label and a short one-line description', () => {
        for (const row of rows) {
            expect(row.label.trim()).not.toBe('');
            expect(row.description.trim()).not.toBe('');
            expect(row.description).not.toContain('\n');
            expect(row.description.length).toBeLessThanOrEqual(60);
        }
    });

    it('opening the drawer lightens the scrim (live preview) and dims the intro content', () => {
        expect(scrimCenterAlpha).toBeLessThan(Config.Intro.scrimCenterAlpha);
        expect(scrimEdgeAlpha).toBeLessThan(Config.Intro.scrimEdgeAlpha);
        expect(panelDimAlpha).toBeGreaterThan(0);
        expect(panelDimAlpha).toBeLessThan(1);
    });
});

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

    it('the bloom threshold knee is the hard cutoff (#91)', () => {
        expect(FiltersConfig.bloom.knee).toBe(0);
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

    it('the Stalker presence (#143) adds at most 0.035 grain on top (a sense of unease, not a detector)', () => {
        const { maxExtraNoise, nearMeters, farMeters } = Config.GameFeel.StalkerPresence;
        expect(maxExtraNoise).toBeGreaterThan(0);
        expect(maxExtraNoise).toBeLessThanOrEqual(0.035);
        expect(nearMeters).toBeLessThan(farMeters);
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
        Sentry: Config.Sentry.color,
        Switch: Config.Switch.color,
        Gate: Config.Gate.color,
        Exit: Config.Exit.color,
        Stalker: Config.Stalker.color,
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

    it('every skin light keeps a full 0xff channel through its color tween (masked play normalises by it)', () => {
        // HardcoreMask.lightmapPeak assumes the player light's brightest channel is 1: the tint tweens between
        // lightStart and lightEnd per channel, so both need 0xff in the same channel
        const channels = (c: number) => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
        for (const skin of SkinsConfig.presets) {
            const start = channels(skin.lightStart);
            const end = channels(skin.lightEnd);
            expect(start.some((v, i) => v === 0xff && end[i] === 0xff), skin.id).toBe(true);
            // ...in every depth band too (#143: the tint never touches a full channel)
            for (const band of Config.GameFeel.DepthTint.bands) {
                const s = channels(tintForBand(skin.lightStart, band));
                const e = channels(tintForBand(skin.lightEnd, band));
                expect(s.some((v, i) => v === 0xff && e[i] === 0xff), `${skin.id} from depth ${band.fromDepth}`).toBe(true);
            }
        }
    });

    it('depth band 1 is the plain skin color (the OG image and the first caves look as they always did)', () => {
        const [first] = Config.GameFeel.DepthTint.bands;
        expect(first.fromDepth).toBe(1);
        expect([first.red, first.green]).toEqual([1, 1]);
    });

    it(`ball, light start and trail start keep CIELAB ΔE >= ${MIN_DELTA_E} from every entity color`, () => {
        const failures: string[] = [];
        const usedExceptions = new Set<string>();
        for (const skin of SkinsConfig.presets) {
            const fields: Record<string, number> = { ballColor: skin.ballColor, lightStart: skin.lightStart, trailStart: skin.trailStart };
            // The depth-band tints of the light (#143) keep the same distance
            for (const band of Config.GameFeel.DepthTint.bands.slice(1)) fields[`lightStart@depth${band.fromDepth}`] = tintForBand(skin.lightStart, band);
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

    const fixtures = collisionFixtures();

    it('finds the expected fixtures (guards against a silently empty parse)', () => {
        const names = fixtures.map(f => f.name);
        for (const expected of ['Sentry', 'Player', 'Torch', 'Exit', 'Gate', 'Switch', 'Stalker', 'Wall (Level.createLevelEdges)']) {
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

// ---- Stalker tuning ------------------------------------------------------------------------------

describe('Stalker tuning', () => {
    const S = Config.Stalker;

    it('is slower than the player, so it can be outrun', () => {
        expect(S.speed.hunt).toBeLessThan(Config.Movement.maxSpeed);
        expect(S.speed.retreat).toBeLessThan(Config.Movement.maxSpeed);
    });

    it('takes a whole number of LIDAR hits, at least one', () => {
        expect(Number.isInteger(S.hp)).toBe(true);
        expect(S.hp).toBeGreaterThanOrEqual(1);
    });

    it('sees less far than it hears, and hears no farther than a pulse reaches', () => {
        expect(S.senses.sightRange).toBeLessThan(S.senses.hearRange);
        expect(S.senses.hearRange).toBeLessThanOrEqual(LidarConfig.maxRadius);
    });

    it('fits the nav grid: a body of this radius passes between tile-centre waypoints', () => {
        expect(S.radius).toBeLessThanOrEqual(0.45);
        expect(S.nav.clearance).toBeLessThanOrEqual(S.radius);
    });

    it('the death ring grows exactly as fast as the reveal maps the walls', () => {
        expect(S.deathReveal.ring.to).toBe(S.deathReveal.radius);
        expect(S.deathReveal.ring.grow).toBeCloseTo(S.deathReveal.radius / S.deathReveal.speed, 9);
    });
});

// ---- light as health ------------------------------------------------------------------------------

describe('light as health', () => {
    const P = Config.Player;
    const start = EntityLooks.Player.light!.baseRadius;

    it('the third sting puts the light out; earlier stings stop at a floor above "out"', () => {
        expect(P.stingsToFadeOut).toBe(3);
        expect(P.stingFloorRadius).toBeGreaterThan(P.lightOutRadius);
        expect(P.stingFloorRadius).toBeLessThan(start);
    });

    it('the light goes out while it still reads past the orb, and gutters deepest right there (#160)', () => {
        expect(P.lightOutRadius).toBeGreaterThan(P.radius);
        expect(P.lightOutRadius).toBeGreaterThan(LIGHT_OUT_RADIUS);
        expect(P.lightOutRadius).toBeLessThan(Config.GameFeel.LowLight.threshold);
        expect(P.lightOutSnuffDuration).toBeGreaterThan(0);
        expect(P.lightOutSnuffDuration).toBeLessThanOrEqual(1);
    });

    it('fades slowly: positive while playing, never negative in tutorial, a fresh light lasts a minute or more', () => {
        expect(Number.isFinite(P.lightFade.perSecond)).toBe(true);
        expect(P.lightFade.perSecond).toBeGreaterThan(0);
        expect(P.lightFade.tutorialPerSecond).toBeGreaterThanOrEqual(0);
        expect((start - P.lightOutRadius) / P.lightFade.perSecond).toBeGreaterThanOrEqual(60);
    });

    it('one hit never puts a fresh light out, and torches can grow it past the start', () => {
        expect(start).toBeGreaterThan(P.lightRadiusDecrement);
        expect(P.maxLightRadius).toBeGreaterThanOrEqual(start);
    });

    it('the restart card has a fallback line, an aphorism file under public/, positive timings and time to read', () => {
        const D = Config.Transition.death;
        expect(D.fallbackAphorisms.length).toBeGreaterThan(0);
        for (const line of D.fallbackAphorisms) expect(line.trim().length).toBeGreaterThan(0);
        const file = path.join(process.cwd(), 'public', D.aphorismsUrl);
        expect(fs.existsSync(file)).toBe(true);
        expect(parseAphorisms(fs.readFileSync(file, 'utf8')).length).toBeGreaterThan(1);
        expect(D.holdDuration).toBeGreaterThanOrEqual(2.5);
        expect(D.fadeInDuration).toBeGreaterThan(0);
        expect(D.holdDuration).toBeGreaterThan(0);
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

    it('Depths 1-10 still fit with a lit Stalker look (`?debug&stalker=watcher|maw`: one light per Stalker)', () => {
        for (let depth = 1; depth <= 10; depth++) {
            const { summary } = resolveProcGenForDepth(depth);
            expect(summary.totalLights + summary.stalkers, `depth ${depth}`).toBeLessThanOrEqual(DepthScalingConfig.maxTotalLights);
        }
    });
});

// ---- light options -------------------------------------------------------------------------------

describe('light options', () => {
    // Light's constructor does not validate its options: these pins replace those runtime checks
    it.each(Object.entries(EntityLooks).flatMap(([type, look]) => look.light ? [[type, look.light] as const] : []))('%s light: radius, alpha and ray count are in range', (_name, o) => {
        expect(Number.isFinite(o.baseRadius)).toBe(true);
        expect(o.radiusVariance).toBeGreaterThanOrEqual(0);
        expect(o.baseRadius).toBeGreaterThan(o.radiusVariance); // the smallest spawn radius stays positive
        expect(o.alphaVariance).toBeGreaterThanOrEqual(0);
        expect(o.baseAlpha - o.alphaVariance).toBeGreaterThanOrEqual(0); // spawn alpha is baseAlpha ± alphaVariance
        expect(o.baseAlpha + o.alphaVariance).toBeLessThanOrEqual(1);
        expect(Number.isInteger(o.numRays)).toBe(true);
        expect(o.numRays).toBeGreaterThan(0);
    });
});

describe('fixed physics step (T14)', () => {
    it('the most steps one frame can run fit inside the ticker 100 ms frame cap (PIXI minFPS 10)', () => {
        const { hz, maxSubSteps, snapMs } = PhysicsConfig.Step;
        expect(Number.isInteger(maxSubSteps)).toBe(true);
        expect(maxSubSteps).toBeGreaterThanOrEqual(2); // a 30 Hz display needs two per frame
        expect(maxSubSteps / hz).toBeLessThanOrEqual(0.1);
        expect(snapMs).toBeGreaterThan(0);
        expect(snapMs / 1000).toBeLessThan(0.5 / hz); // the snap can never move a frame across a half step
    });
});

describe('LIDAR', () => {
    it('maxRadialSpan is a positive split length below the reach (scanLidar cuts stretches into pieces this long)', () => {
        expect(LidarConfig.maxRadialSpan).toBeGreaterThan(0);
        expect(LidarConfig.maxRadialSpan).toBeLessThan(LidarConfig.maxRadius);
    });
});
