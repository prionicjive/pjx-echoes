// Sound audition (#211): renders a candidate to an AudioBuffer. Synthesized families come from the game's own
// renderer (SfxSynth), so what is picked here is exactly what plays; this file adds the shipped files (as is and
// retuned) and the old map-reveal chime. Plain Web Audio (no Howler: only AudioManager imports it).
import type { SfxName } from '../config/AudioConfig';
import { MapRevealConfig } from '../config/MapRevealConfig';
import type { MusicKey } from '../audio/MusicKey';
import { finish, osc, renderSynthSfx } from '../audio/SfxSynth';
import type { VariantInfo } from './Variants';

const SAMPLE_RATE = 48000;

/** The map-reveal chime the game synthesizes today (AudioManager), for comparison. */
function buildOldChime(ctx: OfflineAudioContext): void {
    const C = MapRevealConfig.chime;
    C.notesHz.forEach((hz, i) => {
        const start = 0.02 + i * C.noteSpacingSeconds;
        const end = start + C.noteDurationSeconds;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(C.volume, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, end);
        osc(ctx, 'sine', hz, start, end - start, 1).connect(g).connect(ctx.destination);
    });
}

const fileCache = new Map<SfxName, Promise<ArrayBuffer | null>>();

function fetchShipped(name: SfxName): Promise<ArrayBuffer | null> {
    let p = fileCache.get(name);
    if (!p) {
        p = fetch(`/audio/sfx/${name}.mp3`)
            .then(r => (r.ok ? r.arrayBuffer() : null))
            .catch(() => null);
        fileCache.set(name, p);
    }
    return p;
}

/** Renders one candidate in `key`; null when it has no sound (no shipped file to play). */
export async function renderVariant(name: SfxName, variant: VariantInfo, key: MusicKey): Promise<AudioBuffer | null> {
    if (variant.id === 'current' && name === 'mapReveal') {
        const ctx = new OfflineAudioContext(2, Math.ceil(1.4 * SAMPLE_RATE), SAMPLE_RATE);
        buildOldChime(ctx);
        return finish(await ctx.startRendering());
    }
    if (variant.id === 'current' || variant.id === 'retuned') {
        const bytes = await fetchShipped(name);
        if (!bytes) return null;
        const rate = variant.rate ?? 1;
        const decoder = new OfflineAudioContext(2, SAMPLE_RATE, SAMPLE_RATE);
        const decoded = await decoder.decodeAudioData(bytes.slice(0));
        const ctx = new OfflineAudioContext(2, Math.ceil((decoded.duration / rate) * SAMPLE_RATE) + 1, SAMPLE_RATE);
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = rate;
        src.connect(ctx.destination);
        src.start(0);
        return finish(await ctx.startRendering());
    }
    return renderSynthSfx(name, variant.id, key, SAMPLE_RATE);
}
