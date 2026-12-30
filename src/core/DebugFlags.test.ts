import { DEFAULT_LIDAR_PALETTE } from '../config/LidarPalettes';
import { describe, expect, it } from 'vitest';
import { DebugConfig } from '../config/DebugConfig';
import { DEFAULT_SENTRY_LOOK } from '../config/SentryLookNames';
import { DEFAULT_STALKER_LOOK } from '../config/StalkerLookNames';
import { createDebugFlags, type DebugToggleKey } from './DebugFlags';

const KEYS: DebugToggleKey[] = [
    'showWallRim', 'showCollisionMarkers', 'showContourWireframe', 'showMapReveal', 'stalkerAlwaysKnows', 'stalkerOldSpeed', 'mouseHoverSteer', 'mouseNoSnap', 'lidarGlowStrokes', 'lightFixedRays', 'weightyTurn', 'motes',
];

describe('?debug parsing', () => {
    it.each(['?debug', '?debug=1', '?debug&leakcheck', '?seed=abc&debug', 'debug'])('%s turns debug on', search => {
        expect(createDebugFlags(search).flags.enabled).toBe(true);
    });

    it.each(['', '?', '?perf', '?leakcheck', '?seed=debug', '?debugx', '?nodebug'])('%j leaves debug off', search => {
        const { flags, toggles } = createDebugFlags(search);
        expect(flags.enabled).toBe(false);
        expect(toggles).toBeNull();
    });
    it('reads the onboarding style and first run only under ?debug (#256)', () => {
        expect(createDebugFlags('?debug&teach=guided').flags.teachStyle).toBe('guided');
        expect(createDebugFlags('?debug&teach=quiet').flags.teachStyle).toBe('quiet');
        expect(createDebugFlags('?debug&teach=loud').flags.teachStyle).toBe('brief');
        expect(createDebugFlags('?teach=quiet').flags.teachStyle).toBe('brief');
        expect(createDebugFlags('?debug&firstrun').flags.firstRun).toBe(true);
        expect(createDebugFlags('?firstrun').flags.firstRun).toBe(false);
    });

    it('opens the panel collapsed only for ?debug=hidden', () => {
        expect(createDebugFlags('?debug=hidden').flags.panel).toBe('hidden');
        expect(createDebugFlags('?debug').flags.panel).toBe('shown');
        expect(createDebugFlags('?debug=1').flags.panel).toBe('shown');
    });
});

describe('debug off (normal play)', () => {
    it('is the frozen DebugConfig defaults and nothing else', () => {
        const { flags } = createDebugFlags('');
        expect(Object.isFrozen(flags)).toBe(true);
        expect(flags).toEqual({ enabled: false, ...DebugConfig, motePull: 'strong', sentryLook: DEFAULT_SENTRY_LOOK, stalkerLook: DEFAULT_STALKER_LOOK, uiFont: 'current', uiFontScope: 'all', googleFont: null, googleTitleFont: null, lidarPalette: DEFAULT_LIDAR_PALETTE, panel: 'shown', teachStyle: 'brief', firstRun: false });
        expect(flags.showMapReveal).toBe(true);
        for (const key of KEYS.filter(k => k !== 'showMapReveal')) expect(flags[key], key).toBe(false);
    });

    it('cannot be written, and DebugConfig itself is frozen', () => {
        const { flags } = createDebugFlags('');
        expect(() => { (flags as { showWallRim: boolean }).showWallRim = true; }).toThrow();
        expect(Object.isFrozen(DebugConfig)).toBe(true);
    });

    it('is one shared object (no per-page allocation)', () => {
        expect(createDebugFlags('').flags).toBe(createDebugFlags('?perf').flags);
    });
});

describe('debug on', () => {
    it('cycles the mote pull through every strength', () => {
        const { flags, toggles } = createDebugFlags('?debug');
        const seen = [flags.motePull];
        for (let i = 0; i < 3; i++) { toggles!.nextMotePull(); seen.push(flags.motePull); }
        expect(seen).toEqual(['strong', 'fierce', 'firm', 'strong']);
    });

    it('starts from the defaults with enabled set', () => {
        expect(createDebugFlags('?debug').flags).toEqual({ enabled: true, ...DebugConfig, motePull: 'strong', sentryLook: DEFAULT_SENTRY_LOOK, stalkerLook: DEFAULT_STALKER_LOOK, uiFont: 'current', uiFontScope: 'all', googleFont: null, googleTitleFont: null, lidarPalette: DEFAULT_LIDAR_PALETTE, panel: 'shown', teachStyle: 'brief', firstRun: false });
    });

    it.each(KEYS)('toggling %s flips only that flag, visible through the read-only view', key => {
        const { flags, toggles } = createDebugFlags('?debug');
        const before = { ...flags };
        expect(toggles!.toggle(key)).toBe(!before[key]);
        expect(flags[key]).toBe(!before[key]);
        for (const other of KEYS.filter(k => k !== key)) expect(flags[other], other).toBe(before[other]);
        expect(toggles!.toggle(key)).toBe(before[key]);
        expect(flags).toEqual(before);
    });

    it('never touches DebugConfig or other instances', () => {
        const a = createDebugFlags('?debug');
        const b = createDebugFlags('?debug');
        a.toggles!.toggle('showCollisionMarkers');
        expect(a.flags.showCollisionMarkers).toBe(true);
        expect(b.flags.showCollisionMarkers).toBe(false);
        expect(DebugConfig.showCollisionMarkers).toBe(false);
        expect(createDebugFlags('').flags.showCollisionMarkers).toBe(false);
    });
});

describe('?depth= override (?debug only, never saved)', () => {
    it.each([
        ['?debug&depth=6', 6],
        ['?depth=1&debug', 1],
        ['?debug&seed=abc&depth=12', 12],
        ['?debug&depth=999', 999],
    ])('%s builds the first procedural cave at depth %i', (search, depth) => {
        expect(createDebugFlags(search).depthOverride).toBe(depth);
    });

    it.each(['?depth=6', '?seed=abc&depth=6', '?debug', '?debug&depth=', '?debug&depth=0', '?debug&depth=-1',
        '?debug&depth=2.5', '?debug&depth=1e3', '?debug&depth=abc', '?debug&depth=1000', '?debug&depth= 4'])(
        '%j has no depth override', search => {
            expect(createDebugFlags(search).depthOverride).toBeNull();
        });
});

describe('?debug&sentry= (#187 Sentry look)', () => {
    it('picks a known look, falls back to the default otherwise, and is ignored without ?debug', () => {
        expect(createDebugFlags('?debug&sentry=void').flags.sentryLook).toBe('void');
        expect(createDebugFlags('?debug&sentry=nebula').flags.sentryLook).toBe('nebula');
        expect(createDebugFlags('?debug&sentry=toString').flags.sentryLook).toBe(DEFAULT_SENTRY_LOOK);
        expect(createDebugFlags('?debug').flags.sentryLook).toBe(DEFAULT_SENTRY_LOOK);
        expect(createDebugFlags('?sentry=void').flags.sentryLook).toBe(DEFAULT_SENTRY_LOOK);
    });
});

describe('?debug&stalker= (Stalker look)', () => {
    it('picks a known look, falls back to the default otherwise, and is ignored without ?debug', () => {
        expect(createDebugFlags('?debug&stalker=default').flags.stalkerLook).toBe('default');
        expect(createDebugFlags('?debug&stalker=maw').flags.stalkerLook).toBe('maw');
        expect(createDebugFlags('?debug&stalker=toString').flags.stalkerLook).toBe(DEFAULT_STALKER_LOOK);
        expect(createDebugFlags('?debug&sentry=void').flags.stalkerLook).toBe(DEFAULT_STALKER_LOOK);
    });

    it('?debug&lidar= picks a LIDAR palette by name, anything else is the default', () => {
        expect(createDebugFlags('?debug&lidar=rainbow').flags.lidarPalette).toBe('rainbow');
        expect(createDebugFlags('?debug&lidar=tamed').flags.lidarPalette).toBe('tamed');
        expect(createDebugFlags('?debug&lidar=toString').flags.lidarPalette).toBe(DEFAULT_LIDAR_PALETTE);
        expect(createDebugFlags('?lidar=rainbow').flags.lidarPalette).toBe(DEFAULT_LIDAR_PALETTE);
        expect(createDebugFlags('?stalker=default').flags.stalkerLook).toBe(DEFAULT_STALKER_LOOK);
    });
});


describe('?debug&font= (#189 UI font preview)', () => {
    it('reads a candidate id and scope', () => {
        const { flags } = createDebugFlags('?debug&font=marcellus&fontScope=title');
        expect(flags.uiFont).toBe('marcellus');
        expect(flags.uiFontScope).toBe('title');
    });

    it.each(['?debug&font=comic&fontScope=everything', '?debug', '?font=cinzel&fontScope=title'])('%s falls back to the game font, every line', search => {
        const { flags } = createDebugFlags(search);
        expect(flags.uiFont).toBe('current');
        expect(flags.uiFontScope).toBe('all');
    });
});

describe('?debug&gfont= / gtitle= (any Google font by name)', () => {
    it('reads clean family names', () => {
        const { flags } = createDebugFlags('?debug&gfont=Share+Tech&gtitle=Cormorant%20SC');
        expect(flags.googleFont).toBe('Share Tech');
        expect(flags.googleTitleFont).toBe('Cormorant SC');
    });

    it.each(['?debug&gfont=a;b', '?debug&gfont=%3Cscript%3E', '?debug&gfont=', '?debug&gtitle=x%22%7D', '?gfont=Share+Tech'])('%s is ignored', search => {
        const { flags } = createDebugFlags(search);
        expect(flags.googleFont).toBeNull();
        expect(flags.googleTitleFont).toBeNull();
    });
});
