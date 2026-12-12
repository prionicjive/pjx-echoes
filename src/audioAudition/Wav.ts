// Sound audition (#211): 16-bit PCM WAV encoding, for the Download button (the source to bake an .mp3 from). Pure.

/** Interleaves `channels` (equal lengths, -1..1, clipped) into a 16-bit PCM WAV file. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
    const nch = channels.length;
    const frames = nch ? channels[0].length : 0;
    const dataBytes = frames * nch * 2;
    const buf = new ArrayBuffer(44 + dataBytes);
    const v = new DataView(buf);
    const ascii = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
    ascii(0, 'RIFF');
    v.setUint32(4, 36 + dataBytes, true);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); // PCM
    v.setUint16(22, nch, true);
    v.setUint32(24, sampleRate, true);
    v.setUint32(28, sampleRate * nch * 2, true);
    v.setUint16(32, nch * 2, true);
    v.setUint16(34, 16, true);
    ascii(36, 'data');
    v.setUint32(40, dataBytes, true);
    let at = 44;
    for (let i = 0; i < frames; i++) {
        for (let ch = 0; ch < nch; ch++) {
            const s = Math.max(-1, Math.min(1, channels[ch][i]));
            v.setInt16(at, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
            at += 2;
        }
    }
    return buf;
}
