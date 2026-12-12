// Synthesized SFX (#211): renders a sound's gesture (SfxGestures) in a family's voice and the game's key with an
// OfflineAudioContext. AudioManager renders the picked set at load (`AudioConfig.voices`, `AudioConfig.key`), so a
// key or family change needs no new files; the sound audition (`/audio.html`) renders the same way, so what the owner
// picked there is exactly what plays. Plain Web Audio (only AudioManager imports Howler).
import type { SfxName, SynthFamily } from '../config/AudioConfig';
import { midiToHz, seededRandom, toneMidi, type MusicKey } from './MusicKey';
import { GESTURES, type Gesture, type GestureNoise, type GestureNote } from './SfxGestures';

/** Every rendered sound peaks here; the volumes in AudioConfig apply on top. */
const PEAK = 0.89;

interface Voice {
    ctx: BaseAudioContext;
    out: AudioNode;
    hz: number;
    t: number;
    dur: number;
    gain: number;
    glide: number;
    attack: number;
}

interface FamilyDef {
    attack: number;
    reverb: { seconds: number; wet: number; dampHz: number };
    voice(v: Voice): void;
}

/** Linear attack to `peak`, then an exponential decay to silence over `dur`. */
function envelope(param: AudioParam, t: number, attack: number, dur: number, peak: number): void {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + dur);
}

export function osc(ctx: BaseAudioContext, type: OscillatorType, hz: number, t: number, dur: number, glide: number): OscillatorNode {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(hz, t);
    if (glide !== 1) o.frequency.exponentialRampToValueAtTime(hz * glide, t + dur);
    o.start(t);
    o.stop(t + dur + 0.1);
    return o;
}

const FAMILY: Record<SynthFamily, FamilyDef> = {
    sonar: {
        attack: 0.006,
        reverb: { seconds: 3.4, wet: 0.5, dampHz: 3200 },
        voice({ ctx, out, hz, t, dur, gain, glide, attack }) {
            for (const [mult, level] of [[1, 1], [2, 0.12]] as const) {
                const g = ctx.createGain();
                envelope(g.gain, t, attack, dur / mult, gain * level);
                osc(ctx, 'sine', hz * mult, t, dur, glide).connect(g).connect(out);
            }
        },
    },
    crystal: {
        attack: 0.003,
        reverb: { seconds: 2.6, wet: 0.4, dampHz: 7500 },
        voice({ ctx, out, hz, t, dur, gain, glide, attack }) {
            const carrier = osc(ctx, 'sine', hz, t, dur, glide);
            const mod = osc(ctx, 'sine', hz * 3.51, t, dur, glide);
            const depth = ctx.createGain();
            depth.gain.setValueAtTime(hz * 2.6, t);
            depth.gain.exponentialRampToValueAtTime(hz * 0.15, t + dur * 0.6);
            mod.connect(depth).connect(carrier.frequency);
            const g = ctx.createGain();
            envelope(g.gain, t, attack, dur, gain * 0.8);
            carrier.connect(g).connect(out);
            // An inharmonic partial that dies fast: the "glass" in the strike
            const p = ctx.createGain();
            envelope(p.gain, t, attack, dur * 0.35, gain * 0.18);
            osc(ctx, 'sine', hz * 2.756, t, dur, glide).connect(p).connect(out);
        },
    },
    analog: {
        attack: 0.004,
        reverb: { seconds: 1.2, wet: 0.22, dampHz: 2600 },
        voice({ ctx, out, hz, t, dur, gain, glide, attack }) {
            const filter = ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.Q.value = 5;
            filter.frequency.setValueAtTime(Math.min(hz * 10, 12000), t);
            filter.frequency.exponentialRampToValueAtTime(Math.max(hz * 1.5, 80), t + attack + dur * 0.7);
            const crush = ctx.createWaveShaper();
            crush.curve = crushCurve(24);
            const g = ctx.createGain();
            envelope(g.gain, t, attack, dur, gain * 0.55);
            const sq = ctx.createGain();
            sq.gain.value = 0.45;
            osc(ctx, 'square', hz, t, dur, glide).connect(sq).connect(filter);
            const tri = ctx.createGain();
            tri.gain.value = 0.7;
            osc(ctx, 'triangle', hz * 1.004, t, dur, glide).connect(tri).connect(filter);
            filter.connect(crush).connect(g).connect(out);
        },
    },
};

/** A staircase transfer curve: `levels` amplitude steps, the retro crunch. */
function crushCurve(levels: number): Float32Array<ArrayBuffer> {
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
        const x = (i / (curve.length - 1)) * 2 - 1;
        curve[i] = Math.round(x * levels) / levels;
    }
    return curve;
}

/** Seeded white noise (the same on every render). */
function noiseBuffer(ctx: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
    const buf = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
    const rnd = seededRandom(seed);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
    return buf;
}

/** A cave: stereo decaying noise, darker as it decays (one-pole lowpass whose cutoff falls). */
function caveImpulse(ctx: BaseAudioContext, seconds: number, dampHz: number): AudioBuffer {
    const n = Math.ceil(seconds * ctx.sampleRate);
    const ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const rnd = seededRandom(7919 + ch);
        const d = ir.getChannelData(ch);
        let lp = 0;
        const preDelay = Math.floor(0.018 * ctx.sampleRate);
        for (let i = preDelay; i < n; i++) {
            const k = i / n;
            const cutoff = dampHz * (1 - 0.8 * k);
            const a = 1 - Math.exp((-2 * Math.PI * cutoff) / ctx.sampleRate);
            lp += a * (rnd() * 2 - 1 - lp);
            d[i] = lp * Math.pow(1 - k, 2.2);
        }
    }
    return ir;
}

function playNoise(ctx: BaseAudioContext, out: AudioNode, n: GestureNoise, seed: number): void {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx, n.dur + 0.1, seed);
    const f = ctx.createBiquadFilter();
    f.type = n.filter;
    f.Q.value = n.q ?? 0.7;
    f.frequency.setValueAtTime(n.from, n.at);
    if (n.to !== n.from) f.frequency.exponentialRampToValueAtTime(n.to, n.at + n.dur);
    const g = ctx.createGain();
    envelope(g.gain, n.at, n.attack ?? 0.01, n.dur, n.gain);
    src.connect(f).connect(g).connect(out);
    src.start(n.at);
    src.stop(n.at + n.dur + 0.1);
}

function buildGesture(ctx: OfflineAudioContext, gesture: Gesture, family: SynthFamily, key: MusicKey): void {
    const def = FAMILY[family];
    const bus = ctx.createGain();
    bus.connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = caveImpulse(ctx, def.reverb.seconds, def.reverb.dampHz);
    const send = ctx.createGain();
    send.gain.value = def.reverb.wet * (gesture.space ?? 1);
    bus.connect(send).connect(reverb).connect(ctx.destination);

    if (gesture.echo) {
        const delay = ctx.createDelay(2);
        delay.delayTime.value = gesture.echo.time;
        const fb = ctx.createGain();
        fb.gain.value = gesture.echo.feedback;
        const darken = ctx.createBiquadFilter();
        darken.type = 'lowpass';
        darken.frequency.value = 2400;
        const wet = ctx.createGain();
        wet.gain.value = gesture.echo.wet;
        bus.connect(delay);
        delay.connect(darken).connect(fb).connect(delay);
        darken.connect(wet).connect(send);
        wet.connect(ctx.destination);
    }

    gesture.notes.forEach((n: GestureNote) =>
        def.voice({
            ctx,
            out: bus,
            hz: midiToHz(toneMidi(key, n.note, n.shift)),
            t: n.at,
            dur: n.dur,
            gain: n.gain,
            glide: n.glide ?? 1,
            attack: n.attack ?? def.attack,
        }),
    );
    (gesture.noise ?? []).forEach((n, i) => playNoise(ctx, bus, n, 101 + i));
}

/** Peak-normalize to PEAK (every candidate, the shipped files too, so they compare at one level) and fade the last 40 ms, in place. */
export function finish(buf: AudioBuffer): AudioBuffer {
    let peak = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        for (const s of buf.getChannelData(ch)) peak = Math.max(peak, Math.abs(s));
    }
    const scale = peak > 0 ? PEAK / peak : 1;
    const fade = Math.min(buf.length, Math.floor(0.04 * buf.sampleRate));
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) {
            const tail = d.length - i;
            d[i] *= scale * (tail < fade ? tail / fade : 1);
        }
    }
    return buf;
}

/** Renders `name` in `family`'s voice, in `key`. Rejects where offline rendering is unavailable. */
export async function renderSynthSfx(name: SfxName, family: SynthFamily, key: MusicKey, sampleRate = 48000): Promise<AudioBuffer> {
    const gesture = GESTURES[name];
    const ctx = new OfflineAudioContext(2, Math.ceil(gesture.length * sampleRate), sampleRate);
    buildGesture(ctx, gesture, family, key);
    return finish(await ctx.startRendering());
}
