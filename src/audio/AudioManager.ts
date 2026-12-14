import { Howl, Howler } from 'howler';
import gsap from 'gsap';
import { Config } from '../config/Config';
import type { SfxName } from '../config/AudioConfig';
import { SafeStorage } from '../storage/SafeStorage';
import { renderSynthSfx } from './SfxSynth';

interface AudioSave {
    muted: boolean;
    masterVolume: number;
}

const DEFAULT_SAVE: AudioSave = {
    muted: false,
    masterVolume: Config.Audio.defaultMasterVolume,
};

function sanitizeSave(raw: unknown, defaults: AudioSave): AudioSave {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    return {
        muted: typeof r.muted === 'boolean' ? r.muted : defaults.muted,
        masterVolume:
            typeof r.masterVolume === 'number' && Number.isFinite(r.masterVolume)
                ? Math.min(1, Math.max(0, r.masterVolume))
                : defaults.masterVolume,
    };
}

const MUSIC_KEY = 'music:main';

// Same events Howler's own unlock listens for. These are the only ones that browsers treat as a
// user activation for audio (touchstart and pointerdown are not, on iOS).
const GESTURE_EVENTS = ['touchend', 'click', 'keydown'] as const;

/**
 * Central audio facade (singleton, same convention as SkinManager). Game code calls semantic
 * methods (`playSfx('lidar')`) and never touches Howler.
 *
 * - SFX: a sound with a synth voice (`Config.Audio.voices`, #211) renders at boot in `Config.Audio.key` and plays as a
 *   Web Audio buffer through Howler's master gain (mute and volume apply); its file, where one ships, is a Web Audio
 *   Howl that plays only until the render is ready or if it fails. Overlapping playback, per-sound throttle.
 * - Music: one HTML5 (streamed) looping Howl, created on the first user gesture so a 1-10 MB
 *   file never competes with initial load, and so Howler's unlocked HTML5 audio pool exists.
 * - Missing or undecodable files warn once, then that sound is a silent no-op.
 * - Mute / master volume persist via SafeStorage under their own versioned key.
 */
export class AudioManager {
    static readonly instance = new AudioManager();

    private readonly storage = new SafeStorage<AudioSave>(
        Config.Audio.storageKey, DEFAULT_SAVE, sanitizeSave
    );

    private readonly sfx = new Map<SfxName, Howl>();
    /** Rendered synth voices (#211), ready to play. */
    private readonly synth = new Map<SfxName, AudioBuffer>();
    /** Synth voices that failed to render (no OfflineAudioContext, or an error): their file plays instead. */
    private readonly synthFailed = new Set<SfxName>();
    private readonly lastPlayedAt = new Map<SfxName, number>();
    /** Asset keys that failed to load; each warns once and is skipped from then on. */
    private readonly failed = new Set<string>();

    private music: Howl | null = null;
    private musicPlayId: number | null = null;
    private pausedForHidden = false;

    /** Music level multiplier driven by ducking (1 = full). Tweened with GSAP on this plain object. */
    private readonly duck = { level: 1 };
    private duckTween: gsap.core.Tween | null = null;

    private armed = false;
    private gestureSeen = false;
    /** Music stays off until the game asks for it (Play on the intro screen); see enableMusic(). */
    private musicAllowed = false;
    /** A gamepad-nudged `resume()` is still in flight (see nudge()). */
    private nudgePending = false;
    /** A `resumeContext()` call is still in flight: one at a time (each refused resume() logs a browser warning). */
    private resumePending = false;
    /** Gestures that found the Web Audio context not running and resumed it (shown on the `?debug` line). */
    private gestureResumes = 0;
    /** A gamepad button was pressed this session (see nudge()): the one-tap sound prompt may apply (#158). */
    private padUsed = false;

    private readonly muteListeners = new Set<(muted: boolean) => void>();

    private constructor() {
        Howler.mute(this.storage.get().muted);
        Howler.volume(this.storage.get().masterVolume);
        // Howler suspends an idle context after 30 s and resumes it on the next play(), outside any
        // gesture, where iOS can refuse: SFX then go silent while the HTML5 music plays on (#159).
        // An idle running context costs next to nothing, so it stays running.
        Howler.autoSuspend = false;
    }

    // ---- Setup ---------------------------------------------------------------------------

    /**
     * Loads the SFX and starts listening for the first user gesture. Safe to call without
     * awaiting; call once after the game's own assets have loaded.
     */
    init(): void {
        if (this.armed) return;
        this.armed = true;

        // Every Howl is still built (a synth voice's file is its fallback), and the first one registers Howler's
        // own unlock handler, which the music's HTML5 pool depends on (see below).
        for (const name of Object.keys(Config.Audio.sfx) as SfxName[]) {
            this.getSfx(name);
        }
        void this.renderSynthVoices();

        // Registered AFTER the SFX Howls exist so that, on the same event, Howler's own unlock
        // handler (registered when the first Howl was built) runs first and fills its pool of
        // unlocked HTML5 Audio nodes. The music Howl then gets one of those nodes.
        // They stay for the page's lifetime: iOS can leave the context suspended or interrupted
        // after an app switch, and only a gesture reliably resumes it (#159).
        for (const type of GESTURE_EVENTS) {
            document.addEventListener(type, this.onGesture, true);
        }
        document.addEventListener('visibilitychange', this.onVisibilityChange);
    }

    // ---- SFX -----------------------------------------------------------------------------

    /**
     * Renders every synth-voiced sound, one at a time (an offline render runs off the main thread; one at a time
     * keeps boot smooth). Uses the context's own rate so playback needs no resampling.
     */
    private async renderSynthVoices(): Promise<void> {
        const key = Config.Audio.key;
        const rate = (Howler.ctx as AudioContext | undefined)?.sampleRate ?? 48000;
        for (const name of Object.keys(Config.Audio.voices) as SfxName[]) {
            const voice = Config.Audio.voices[name];
            if (voice === 'file') continue;
            try {
                if (typeof OfflineAudioContext === 'undefined') throw new Error('no OfflineAudioContext');
                this.synth.set(name, await renderSynthSfx(name, voice, key, rate));
            } catch (err) {
                this.synthFailed.add(name);
                console.warn(`[audio] synth "${name}" (${voice}) did not render; its file plays instead.`, err);
            }
        }
    }

    /** Plays a rendered synth voice through Howler's master gain. False if it could not. */
    private playSynth(name: SfxName, rate: number): boolean {
        const buffer = this.synth.get(name);
        const ctx = Howler.ctx as AudioContext | undefined;
        const out = Howler.masterGain as GainNode | undefined;
        if (!buffer || !ctx || !out) return false;
        try {
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            src.playbackRate.value = rate;
            const gain = ctx.createGain();
            gain.gain.value = Config.Audio.sfx[name].volume;
            src.connect(gain).connect(out);
            src.onended = () => gain.disconnect();
            src.start();
            return true;
        } catch {
            return false;
        }
    }

    /** `rate` changes the pitch (and length) of this one play: 1 = as recorded (the rising Sentry pickups, #136). */
    playSfx(name: SfxName, rate = 1): void {
        if (!this.gestureSeen) return;
        const def = Config.Audio.sfx[name];
        const now = performance.now();
        const last = this.lastPlayedAt.get(name);
        if (last !== undefined && now - last < def.minIntervalMs) return;

        if (this.synth.has(name)) {
            this.resumeContext();
            if (this.playSynth(name, rate)) {
                this.lastPlayedAt.set(name, now);
                return;
            }
        }

        const failed = this.failed.has(`sfx:${name}`);
        // The map-reveal chime is the one SFX with a synthesized fallback (no asset needed)
        if (failed && name !== 'mapReveal') return;

        const howl = failed ? null : this.getSfx(name);
        if (name === 'mapReveal' && (!howl || howl.state() !== 'loaded')) {
            this.lastPlayedAt.set(name, now);
            this.playSynthChime();
            return;
        }
        if (!howl) return;
        this.lastPlayedAt.set(name, now);
        // Howler only resumes a context it suspended itself; one the OS suspended stays frozen and
        // the sound would wait in it. Try here too (a gesture is what reliably works on iOS).
        this.resumeContext();
        try {
            const id = howl.play();
            if (rate !== 1) howl.rate(rate, id);
        } catch {
            // Never let audio take the game down.
        }
    }

    /**
     * Fallback for the map-reveal reward: a short rising three-note sine arpeggio. Routed through
     * Howler's master gain so mute and master volume apply. Any failure is silent.
     */
    private playSynthChime(): void {
        try {
            const ctx = Howler.ctx;
            const out = Howler.masterGain;
            if (!ctx || !out) return;
            if (ctx.state === 'suspended') void ctx.resume();

            const C = Config.MapReveal.chime;
            const t0 = ctx.currentTime + 0.02;
            C.notesHz.forEach((hz, i) => {
                const start = t0 + i * C.noteSpacingSeconds;
                const end = start + C.noteDurationSeconds;
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = hz;
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(C.volume, start + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, end);
                osc.connect(gain).connect(out);
                osc.start(start);
                osc.stop(end + 0.05);
            });
        } catch {
            // Never let audio take the game down.
        }
    }

    /** Wall bump: ignores glancing contacts below the configured impact speed (m/s). */
    playBump(impactSpeed: number): void {
        if (impactSpeed < Config.Audio.bumpMinImpactSpeed) return;
        this.playSfx('bump');
    }

    private getSfx(name: SfxName): Howl | null {
        const existing = this.sfx.get(name);
        if (existing) return existing;
        const key = `sfx:${name}`;
        if (this.failed.has(key)) return null;

        const def = Config.Audio.sfx[name];
        try {
            const howl = new Howl({
                src: [...def.src],
                volume: def.volume,
                preload: true,
                onloaderror: (_id, err) => this.markFailed(key, def.src[0], err),
                onplayerror: (_id, err) => this.markFailed(key, def.src[0], err),
            });
            this.sfx.set(name, howl);
            return howl;
        } catch (err) {
            this.markFailed(key, def.src[0], err);
            return null;
        }
    }

    // ---- Music ---------------------------------------------------------------------------

    /**
     * Lets the background music play and starts it. Call synchronously from the user gesture that
     * should start it (e.g. the Play button's click handler). Until this is called, gestures still
     * unlock audio (SFX work) but music never starts, which keeps the intro screen silent.
     * `fadeInSeconds` > 0 fades the music in from silence.
     */
    enableMusic(fadeInSeconds = 0): void {
        this.musicAllowed = true;
        // Fade in from silence when starting cold or resuming after suspendMusic() (level 0)
        if (fadeInSeconds > 0 && (!this.music?.playing() || this.duck.level < 1)) {
            this.duckTween?.kill();
            this.duck.level = 0;
            this.applyMusicVolume();
            this.tweenDuck(1, fadeInSeconds);
        }
        this.startMusic();
    }

    /**
     * Fades the music out and pauses it (intro re-opened mid-session). Music stays gated off
     * (`musicAllowed = false`) so the visibility handler and gesture retries can't restart it
     * behind the menu; the next enableMusic() (Play) resumes it.
     */
    suspendMusic(fadeSeconds = 0.4): void {
        this.musicAllowed = false;
        this.duckTween?.kill();
        this.duckTween = gsap.to(this.duck, {
            level: 0,
            duration: fadeSeconds,
            ease: 'power1.inOut',
            onUpdate: () => this.applyMusicVolume(),
            onComplete: () => {
                if (this.musicAllowed) return; // Resumed before the fade finished
                try {
                    if (this.music?.playing()) this.music.pause();
                } catch {
                    // Never let audio take the game down.
                }
            },
        });
    }

    /** Starts (or resumes) the background music. Needs enableMusic() and a prior user gesture; otherwise a no-op. */
    startMusic(): void {
        if (!this.musicAllowed || !this.gestureSeen || this.failed.has(MUSIC_KEY) || document.hidden) return;

        try {
            if (!this.music) {
                const def = Config.Audio.music.main;
                this.music = new Howl({
                    src: [...def.src],
                    html5: true, // Stream; don't decode the whole file into memory
                    loop: true,
                    volume: this.musicVolume(),
                    onloaderror: (_id, err) => this.markFailed(MUSIC_KEY, def.src[0], err),
                    // Playback blocked by autoplay policy is not a missing asset: the next
                    // gesture simply retries (see onGesture).
                    onplayerror: () => {},
                });
                // Queued by Howler until the stream is ready to play
                this.musicPlayId = this.music.play();
                return;
            }

            if (this.music.state() !== 'loaded') return; // Initial play() is still queued
            if (!this.music.playing()) this.music.play(this.musicPlayId ?? undefined);
        } catch {
            // Never let audio take the game down.
        }
    }

    /** Fades the music down (level transition cover). */
    duckMusic(): void {
        this.tweenDuck(Config.Audio.music.duckLevel, Config.Audio.music.duckFadeSeconds);
    }

    /** Fades the music out completely (the light went out: the `lightOut` sound rings alone). `restoreMusic` undoes it. */
    silenceMusic(): void {
        this.tweenDuck(0, Config.Audio.music.silenceFadeSeconds);
    }

    /**
     * Fades the music back up (next cave fading in). If the stream stopped behind the cover (a stalled or interrupted
     * HTML5 stream), it starts again here rather than waiting for the next tap or key (#252).
     */
    restoreMusic(): void {
        this.tweenDuck(1, Config.Audio.music.restoreFadeSeconds);
        if (this.musicAllowed && !(this.music?.playing() ?? false)) this.startMusic();
    }

    private tweenDuck(target: number, seconds: number): void {
        this.duckTween?.kill();
        this.duckTween = gsap.to(this.duck, {
            level: target,
            duration: seconds,
            ease: 'power1.inOut',
            onUpdate: () => this.applyMusicVolume(),
        });
    }

    private musicVolume(): number {
        return Config.Audio.music.main.volume * this.duck.level;
    }

    private applyMusicVolume(): void {
        try {
            this.music?.volume(this.musicVolume());
        } catch {
            // ignore
        }
    }

    // ---- Mute / volume -------------------------------------------------------------------

    isMuted(): boolean {
        return this.storage.get().muted;
    }

    toggleMute(): boolean {
        return this.setMuted(!this.isMuted());
    }

    setMuted(muted: boolean): boolean {
        this.storage.update({ muted });
        Howler.mute(muted);
        this.muteListeners.forEach(listener => listener(muted));
        return muted;
    }

    /** Subscribe to mute changes from any source (button, M key). Returns an unsubscribe function. */
    onMuteChanged(listener: (muted: boolean) => void): () => void {
        this.muteListeners.add(listener);
        return () => this.muteListeners.delete(listener);
    }

    getMasterVolume(): number {
        return this.storage.get().masterVolume;
    }

    setMasterVolume(volume: number): void {
        const v = Math.min(1, Math.max(0, volume));
        this.storage.update({ masterVolume: v });
        Howler.volume(v);
    }

    // ---- Gesture unlock / lifecycle ------------------------------------------------------

    /**
     * Gamepad buttons are not a user activation in most browsers, so this only nudges: it tries to
     * resume the context. If the browser allowed that (it counts the pad press as an activation),
     * audio counts as unlocked and the music may start. Otherwise nothing happens and nothing throws:
     * a real tap, click or key press is still what unlocks audio, and that always retries.
     */
    nudge(): void {
        this.padUsed = true;
        if (this.gestureSeen) {
            this.resumeContext();
            this.startMusic();
            return;
        }
        // Pure-gamepad boot: promote only once the context really runs (a suspended one stays silent)
        try {
            const ctx = Howler.ctx;
            if (!ctx || ctx.state === 'running') {
                if (ctx) this.promoteGesture();
                return;
            }
            if (this.nudgePending) return; // One attempt at a time: each rejected resume() logs a browser warning
            this.nudgePending = true;
            void ctx.resume().then(() => {
                if (ctx.state === 'running') this.promoteGesture();
            }).catch(() => {}).finally(() => { this.nudgePending = false; });
        } catch {
            // Never let audio take the game down.
        }
    }

    /** The browser let a gamepad press unlock audio: treat it like a gesture so music can start. */
    private promoteGesture(): void {
        this.gestureSeen = true;
        this.startMusic();
    }

    /**
     * Every tap, click and key press, for the page's lifetime (capture phase). Cheap when all is
     * well: two state reads. Resumes the context whenever it is not running (an app switch on iOS
     * can leave it suspended or interrupted with the music still playing) and retries the music.
     */
    private readonly onGesture = (e: Event): void => {
        // A pad confirm on the intro calls `.click()` on the control: a synthetic event, never a user
        // activation, so it must not count as the tap that unlocks audio (#158)
        if (!e.isTrusted) return;
        this.gestureSeen = true;
        const ctx = Howler.ctx as AudioContext | undefined;
        if (ctx && ctx.state !== 'running') {
            if (this.resumeContext(true)) this.gestureResumes++;
        }
        if (this.musicAllowed && !(this.music?.playing() ?? false)) this.startMusic();
    };

    /** A gamepad button was pressed this session. */
    wasPadUsed(): boolean {
        return this.padUsed;
    }

    /**
     * Audio still needs a real tap, click or key press: none yet, the SFX context is not running, or
     * the music was started outside a gesture (a pad's Start on Play) and the browser blocked it.
     * Drives the one-tap sound prompt for pad players (#158, `SoundPromptRule`).
     */
    needsTap(): boolean {
        if (!this.gestureSeen) return true;
        try {
            const ctx = Howler.ctx as AudioContext | undefined;
            if (Howler.usingWebAudio && ctx && ctx.state !== 'running') return true;
            return this.musicBlocked();
        } catch {
            return false;
        }
    }

    /** Music should be playing, has loaded, and is not: the browser refused to start it. */
    private musicBlocked(): boolean {
        if (!this.musicAllowed || !this.music || this.failed.has(MUSIC_KEY)) return false;
        if (document.hidden || this.pausedForHidden) return false;
        return this.music.state() === 'loaded' && !this.music.playing();
    }

    private readonly onVisibilityChange = (): void => {
        try {
            if (document.hidden) {
                if (this.music?.playing()) {
                    this.music.pause();
                    this.pausedForHidden = true;
                }
            } else {
                // Not in a gesture, so iOS may refuse; the next tap retries (onGesture).
                this.resumeContext();
                if (this.pausedForHidden) {
                    this.pausedForHidden = false;
                    this.startMusic();
                }
            }
        } catch {
            // ignore
        }
    };

    /**
     * Resumes the Web Audio context if it is not running. Returns true if it asked. One request at
     * a time, except from a gesture (`fromGesture`), which always asks: a request made outside a
     * gesture can stay pending on iOS, and must not block the one that would work.
     */
    private resumeContext(fromGesture = false): boolean {
        try {
            const ctx = Howler.ctx as AudioContext | undefined;
            if (!ctx || ctx.state === 'running') return false;
            if (this.resumePending && !fromGesture) return false;
            this.resumePending = true;
            void ctx.resume().catch(() => {}).finally(() => { this.resumePending = false; });
            return true;
        } catch {
            return false;
        }
    }

    // ---- Diagnostics ---------------------------------------------------------------------

    private markFailed(key: string, src: string, err: unknown): void {
        if (this.failed.has(key)) return;
        this.failed.add(key);
        // A missing file is expected for a synth voice (#211): it only backs the render up
        const name = key.startsWith('sfx:') ? (key.slice(4) as SfxName) : null;
        if (name && Config.Audio.voices[name] !== 'file') return;
        const reason = typeof err === 'string' ? err : err instanceof Error ? err.message : '';
        console.warn(`[audio] "${key}" unavailable (${src}); skipping.${reason ? ` ${reason}` : ''}`);
    }

    /** One-line status for the debug overlay. */
    getDebugLine(): string {
        let music: string;
        if (this.failed.has(MUSIC_KEY)) music = 'missing';
        else if (!this.musicAllowed) music = 'off (intro)';
        else if (!this.music) music = this.gestureSeen ? 'idle' : 'waiting for tap/key';
        else if (this.music.playing()) music = this.duck.level < 1 ? 'playing (ducked)' : 'playing';
        else if (this.pausedForHidden) music = 'paused';
        else music = this.musicBlocked() ? 'blocked (tap/key)' : 'loading';

        // Web Audio (SFX) state: running, suspended or interrupted (iOS, after an app switch)
        const ctx = Howler.ctx as AudioContext | undefined;
        let sfxCtx = ctx ? String(ctx.state) : 'none';
        if (this.gestureResumes > 0) sfxCtx += ` (tap resumes ${this.gestureResumes})`;

        // A synth voice is missing only if its render failed and its file is missing too
        const missing = [...this.failed].filter(k => k !== MUSIC_KEY).map(k => k.replace('sfx:', '') as SfxName)
            .filter(n => Config.Audio.voices[n] === 'file' || this.synthFailed.has(n));
        const synthWanted = Object.values(Config.Audio.voices).filter(v => v !== 'file').length;
        const synth = synthWanted ? ` | Synth: ${this.synth.size}/${synthWanted}${this.synthFailed.size ? ` (failed: ${[...this.synthFailed].join(', ')})` : ''}` : '';
        return `Audio: ${this.isMuted() ? 'MUTED' : 'ON'} (M) | Music: ${music} | SFX ctx: ${sfxCtx}${synth}` +
            (missing.length ? ` | Missing SFX: ${missing.join(', ')}` : '');
    }
}
