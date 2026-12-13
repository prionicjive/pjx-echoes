// Audio: file-based SFX and streamed music. Files live in public/audio/ (served statically,
// never bundled). Missing files are fine: AudioManager warns once per asset and skips it.
//
// `src` lists candidate files in priority order. Howler picks the FIRST entry whose codec the
// browser supports (it does not fall back on a 404), so keep .mp3 first: it plays everywhere,
// so dropping in only .mp3 files always works.

import type { Mode, Tonic } from '../audio/MusicKey';

export type SfxName = 'lidar' | 'bump' | 'torch' | 'sting' | 'sentry' | 'switch' | 'exit' | 'mapReveal' | 'stalkerHit' | 'stalkerDeath' | 'lightOut' | 'menuTick';

/** A synthesized voice family (src/audio/SfxSynth.ts, auditioned at `/audio.html`, #211). */
export type SynthFamily = 'sonar' | 'crystal' | 'analog';
/** Where a sound comes from: its file in public/audio/sfx/, or rendered at load in a synth family. */
export type SfxVoice = 'file' | SynthFamily;

export interface SfxDef {
    src: readonly string[];
    /** 0..1, relative to the master volume */
    volume: number;
    /** Minimum gap between plays of this sound (also guards against duplicate contact events) */
    minIntervalMs: number;
}

const sfx = (name: string, volume: number, minIntervalMs: number): SfxDef => ({
    src: [`/audio/sfx/${name}.mp3`, `/audio/sfx/${name}.ogg`],
    volume,
    minIntervalMs,
});

export const AudioConfig = {
    storageKey: 'pjx-echoes:audio:v1',

    /**
     * The game's musical key (owner, 2026-12-12: F minor, to match the restored music track; B minor before). The sound audition (`/audio.html`, #211) writes every
     * candidate in scale tones and renders it in this key; change it here (or try others with the page's key picker)
     * and every synthesized sound follows. The music track is a recording (F minor: the original track, restored after #215): it does not follow, so the two are kept equal by hand.
     */
    key: { tonic: 'F', mode: 'minor' } as const satisfies { tonic: Tonic; mode: Mode },

    /**
     * Each sound's voice (owner's picks in the audition, 2026-12-12: Sonar for all). A synth voice renders at load in
     * `key` (AudioManager); its file, where one ships, plays only until the render is ready or if rendering fails.
     */
    voices: {
        lidar: 'sonar', bump: 'sonar', torch: 'sonar', sting: 'sonar', sentry: 'sonar', switch: 'sonar',
        exit: 'sonar', mapReveal: 'sonar', stalkerHit: 'sonar', stalkerDeath: 'sonar', lightOut: 'sonar',
        menuTick: 'sonar',
    } satisfies Record<SfxName, SfxVoice> as Record<SfxName, SfxVoice>,
    defaultMasterVolume: 1,

    sfx: {
        lidar: sfx('lidar', 0.8, 150),
        bump: sfx('bump', 0.4, 180),
        torch: sfx('torch', 0.15, 100),
        // A Stalker's touch (light lost)
        sting: sfx('sting', 0.15, 100),
        sentry: sfx('sentry', 0.4 , 100),
        switch: sfx('switch', 0.5, 250),
        exit: sfx('exit', 1.0, 1000),
        // Optional: until mapReveal.mp3 loads, AudioManager plays a synthesized chime instead
        mapReveal: sfx('mapReveal', 0.7, 1500),
        // Optional (silent until the files exist)
        stalkerHit: sfx('stalkerHit', 0.6, 100),
        stalkerDeath: sfx('stalkerDeath', 0.8, 200),
        // Optional: the player's light went out (the cave restarts)
        lightOut: sfx('lightOut', 0.8, 1000),
        // The intro's keyboard / gamepad cursor moved (#143): a soft tick, synth only (no file ships)
        menuTick: sfx('menuTick', 0.25, 40),
    } satisfies Record<SfxName, SfxDef>,

    /**
     * Sentry pickups climb a major pentatonic (#136): pickup n of a cave's N plays `sentry` at the degree N - n below
     * `topDegree`, so the last one (the map reveal, whose chime follows) always lands on the top note. Degrees count
     * pentatonic steps from the sample's own pitch (0 = as recorded, 3 = +7 semitones, -5 = an octave down); the
     * climb never starts below `lowestDegree`.
     */
    sentryPitch: { topDegree: 3, lowestDegree: -5 },

    /** Wall bumps: ignored below this speed into the wall (m/s). Player max speed is ~7. */
    bumpMinImpactSpeed: 1.5,

    music: {
        main: {
            src: ['/audio/music/main.mp3', '/audio/music/main.ogg'] as readonly string[],
            volume: 0.5,
        },
        /** Fade-in when Play on the intro screen first starts the music */
        introFadeInSeconds: 1.5,
        /** Music level (as a fraction of its volume) while a level transition covers the screen */
        duckLevel: 0.25,
        duckFadeSeconds: 0.5,
        /** Fade to silence when the light goes out (`silenceMusic`) */
        silenceFadeSeconds: 0.6,
        restoreFadeSeconds: 1.0,
    },

    /**
     * One-tap prompt for gamepad players whose audio is still locked (#158): WebKit never counts a
     * pad press as a user activation. Shown next to Play on the intro, and once in the cave as a
     * line that fades by itself. Wording approved by the owner.
     */
    soundPrompt: {
        text: 'Tap once to turn on sound',
        /** In-cave line: delay after play starts, fade in, hold, fade out (seconds) */
        caveDelay: 0.8,
        fadeIn: 0.8,
        hold: 4,
        fadeOut: 1.2,
        /** Fade-out when a tap unlocks audio while the line shows */
        fadeOutEarly: 0.35,
        opacity: 0.6,
    },
};
