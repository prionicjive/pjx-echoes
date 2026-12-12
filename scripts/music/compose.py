#!/usr/bin/env python3
"""
Echoes main theme: an original piece rendered entirely from code (no samples, no third-party
audio), so the project owns it outright. Slow felt piano in B minor over a drone and a static / hum bed:
  - piano: additive strings with inharmonic partials, two detuned strings per note, felt
    low-pass, hammer thump, tape wow
  - bed: a mains-like hum pitched on B, comb-resonated noise that "sings" on B and F#, a
    slowly sweeping whir, granular smears of the piano itself, crackle and hiss
  - one long synthetic reverb, then an equal-power crossfade of the tail into the head so the
    file loops seamlessly

Usage: python3 scripts/music/compose.py <out.wav> [--seed N]
Then:  ffmpeg -i out.wav -codec:a libmp3lame -q:a 2 public/audio/music/main.mp3
Needs numpy + scipy. Deterministic for a given seed.
"""
import argparse
import wave

import numpy as np
from scipy import signal

SR = 44100
BPM = 50.0
BEAT = 60.0 / BPM
BAR = 4 * BEAT

NOTE = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'Gb': 6,
        'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}


def m(name: str) -> int:
    """'F#4' -> MIDI number."""
    pitch, octave = name[:-1], int(name[-1])
    return 12 * (octave + 1) + NOTE[pitch]


def hz(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


# ---------------------------------------------------------------------------------------------
# Score (bars of 4/4). Chords are left-hand voicings; the melody is (beat offset, note, beats).
# Original material: B minor, add9 / maj7 colours, a sparse right hand.
# ---------------------------------------------------------------------------------------------

CHORDS = {
    'Bm9':    ['B1', 'F#2', 'C#3', 'D3', 'A3'],
    'Gmaj7':  ['G1', 'D2', 'B2', 'F#3', 'A3'],
    'D/F#':   ['F#1', 'D2', 'A2', 'E3', 'F#3'],
    'Em9':    ['E1', 'B1', 'G2', 'D3', 'F#3'],
    'Gmaj9':  ['G1', 'D2', 'A2', 'B2', 'F#3'],
    'F#sus':  ['F#1', 'C#2', 'B2', 'C#3', 'E3'],
    'F#7':    ['F#1', 'C#2', 'A#2', 'C#3', 'E3'],
    'A6':     ['A1', 'E2', 'C#3', 'F#3', 'B3'],
    'Bm7':    ['B1', 'F#2', 'D3', 'A3', 'C#4'],
    'D/A':    ['A1', 'D2', 'F#2', 'A2', 'E3'],
    'G#11':   ['G1', 'D2', 'B2', 'C#3', 'F#3'],   # Gmaj7#11
    'Em/D':   ['D1', 'B1', 'E2', 'G2', 'B2'],
    'Bm':     ['B1', 'F#2', 'B2', 'D3', 'F#3'],
}

# Arpeggio order through the five voicing notes, eighth notes; a different shape per section.
ARP_A = [0, 1, 2, 4, 3, 2, 1, 2]
ARP_B = [0, 2, 1, 3, 4, 3, 2, 1]

# Melody phrases (beat in bar, note, length in beats); None = rest bar.
MEL_A = [
    [(1.0, 'F#4', 2.5), (3.5, 'E4', 0.5)],
    [(0.0, 'D4', 1.5), (1.5, 'B3', 0.5), (2.0, 'D4', 2.0)],
    [(0.5, 'E4', 1.0), (1.5, 'F#4', 1.0), (2.5, 'A4', 1.5)],
    [(0.0, 'G4', 3.0), (3.0, 'F#4', 1.0)],
    [(1.0, 'F#4', 1.5), (2.5, 'B4', 1.5)],
    [(0.0, 'A4', 1.0), (1.0, 'F#4', 1.0), (2.0, 'D4', 2.0)],
    [(0.5, 'E4', 1.0), (1.5, 'G4', 1.0), (2.5, 'F#4', 1.0), (3.5, 'E4', 0.5)],
    [(0.0, 'C#4', 2.0), (2.0, 'A#3', 2.0)],
]
MEL_B = [
    [(0.0, 'B4', 1.5), (1.5, 'A4', 0.5), (2.0, 'F#4', 2.0)],
    [(0.5, 'E4', 1.0), (1.5, 'C#5', 2.5)],
    [(0.0, 'D5', 2.0), (2.0, 'C#5', 1.0), (3.0, 'B4', 1.0)],
    [(0.0, 'A4', 3.0), (3.0, 'F#4', 1.0)],
    [(0.5, 'G4', 1.0), (1.5, 'B4', 1.0), (2.5, 'D5', 1.5)],
    [(0.0, 'C#5', 2.0), (2.0, 'B4', 1.0), (3.0, 'G4', 1.0)],
    [(0.0, 'F#4', 4.0)],
    [(1.0, 'E4', 1.0), (2.0, 'C#4', 2.0)],
]

PROG_A = ['Bm9', 'Gmaj7', 'D/F#', 'Em9', 'Bm9', 'Gmaj9', 'Em9', 'F#7']
PROG_B = ['Gmaj7', 'A6', 'Bm7', 'D/A', 'G#11', 'Em9', 'Bm', 'F#sus']

# Form: (section label, progression, melody or None, arpeggio, density 0..1, bed level 0..1)
FORM = (
    [('intro', ['Bm9', 'Bm9', 'Gmaj7', 'Gmaj7'], None, ARP_A, 0.25, 1.0)]
    + [('A', PROG_A, MEL_A, ARP_A, 0.55, 0.7)]
    + [('B', PROG_B, MEL_B, ARP_B, 0.7, 0.65)]
    + [('A2', PROG_A, MEL_A[:4] + [None] * 4, ARP_A, 0.45, 0.9)]
    + [('outro', ['Em/D', 'Gmaj7', 'Bm9', 'Bm9'], None, ARP_A, 0.2, 1.0)]
)


# ---------------------------------------------------------------------------------------------
# Piano
# ---------------------------------------------------------------------------------------------

def piano_note(midi: int, vel: float, hold: float, rng: np.random.Generator) -> np.ndarray:
    """One felt-piano note, mono. hold = seconds until the damper (the sustain pedal is mostly
    down, so holds are long)."""
    f0 = hz(midi)
    # Decay: low notes ring longer.
    t60 = float(np.clip(9.0 - (midi - 36) * 0.11, 2.2, 10.0))
    length = min(hold + 0.6, t60 * 0.9) if hold < t60 else t60
    n = int(length * SR)
    t = np.arange(n) / SR
    inharm = 0.00012 * 2 ** ((midi - 60) / 24)
    out = np.zeros(n)
    bright = 0.35 + 0.65 * vel
    n_partials = int(min(18, max(4, 7000 // f0)))
    for k in range(1, n_partials + 1):
        fk = k * f0 * np.sqrt(1 + inharm * k * k)
        if fk > 12000:
            break
        amp = (1.0 / k ** (2.1 - bright)) * (1.0 if k == 1 else 0.85)
        # Felt hammer: a soft notch around the 7th-9th partials.
        if 7 <= k <= 9:
            amp *= 0.35
        # Low strings: a weak fundamental, as on a real piano (and no mud under the bed).
        if fk < 160:
            amp *= (fk / 160) ** 1.5
        tau_fast = 0.25 * t60 / (1 + 0.6 * (k - 1)) / 6.9
        tau_slow = t60 / (1 + 0.25 * (k - 1)) / 6.9
        env = 0.55 * np.exp(-t / tau_fast) + 0.45 * np.exp(-t / tau_slow)
        det = fk * (2 ** (rng.uniform(0.6, 1.4) / 1200) - 1)
        ph = rng.uniform(0, 2 * np.pi, 2)
        out += amp * env * 0.5 * (np.sin(2 * np.pi * (fk - det) * t + ph[0])
                                  + np.sin(2 * np.pi * (fk + det) * t + ph[1]))
    # Attack and damper release.
    atk = int(0.004 * SR)
    out[:atk] *= np.linspace(0, 1, atk)
    if hold < length:
        r0 = int(hold * SR)
        rel = np.exp(-(t[r0:] - hold) / 0.18)
        out[r0:] *= rel
    # Hammer thump: a short low-passed noise burst.
    th = int(0.03 * SR)
    burst = rng.standard_normal(th) * np.exp(-np.arange(th) / (0.006 * SR))
    b, a = signal.butter(2, min(0.95, (f0 * 3) / (SR / 2)))
    out[:th] += 0.05 * vel * signal.lfilter(b, a, burst)
    # Felt: velocity-dependent low-pass.
    cutoff = 900 + 5200 * vel ** 1.5 + f0 * 2
    b, a = signal.butter(1, min(0.95, cutoff / (SR / 2)))
    out = signal.lfilter(b, a, out)
    return out * (0.25 + 0.75 * vel ** 1.3)


def pan(mono: np.ndarray, p: float) -> np.ndarray:
    """p in -1..1, equal power."""
    a = (p + 1) * np.pi / 4
    return np.stack([mono * np.cos(a), mono * np.sin(a)], axis=1)


def place(buf: np.ndarray, x: np.ndarray, at: float) -> None:
    i = int(at * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(x))
    buf[i:j] += x[: j - i]


def render_piano(total: float, rng: np.random.Generator) -> tuple[np.ndarray, list]:
    buf = np.zeros((int(total * SR), 2))
    events = []
    bar_i = 0
    for label, prog, mel, arp, density, _bed in FORM:
        for bi, chord in enumerate(prog):
            t0 = bar_i * BAR
            notes = [m(x) for x in CHORDS[chord]]
            # Bass: the root on beat 1, held with pedal through the bar.
            events.append((t0 + rng.normal(0, 0.008), notes[0], 0.32, BAR * 1.1))
            for step, idx in enumerate(arp):
                if step == 0:
                    continue
                if rng.random() > density:
                    continue
                tt = t0 + step * BEAT / 2 + rng.normal(0, 0.012)
                v = 0.28 + 0.12 * rng.random() - (0.05 if step % 2 else 0)
                events.append((tt, notes[idx], v, BAR - step * BEAT / 2 + 0.6))
            if mel is not None and mel[bi] is not None:
                for beat, name, beats in mel[bi]:
                    tt = t0 + beat * BEAT + rng.normal(0, 0.015)
                    v = 0.5 + 0.18 * rng.random()
                    events.append((tt, m(name), v, beats * BEAT + 0.35))
                    # A quiet octave doubling now and then, Sakamoto-style.
                    if label == 'B' and beats >= 2:
                        events.append((tt + 0.01, m(name) + 12, v * 0.35, beats * BEAT + 0.2))
            elif mel is None and label in ('intro', 'outro') and bi % 2 == 1:
                # Lone high bells over the bed.
                tt = t0 + 2 * BEAT + rng.normal(0, 0.02)
                events.append((tt, m(rng.choice(['F#5', 'C#5', 'D5', 'A4'])), 0.22, 2 * BEAT))
            bar_i += 1
    for tt, midi, v, hold in events:
        x = piano_note(midi, v, hold, rng)
        p = float(np.clip((midi - 60) / 30, -0.6, 0.6))
        place(buf, pan(x, p), max(0.0, tt))
    return buf, events


def tape_wow(x: np.ndarray, rng: np.random.Generator, depth_ms: float = 1.4) -> np.ndarray:
    n = len(x)
    t = np.arange(n) / SR
    d = (depth_ms / 1000) * (0.6 * np.sin(2 * np.pi * 0.31 * t + rng.uniform(0, 6))
                              + 0.4 * np.sin(2 * np.pi * 0.087 * t + rng.uniform(0, 6)))
    d += (0.08 / 1000) * np.sin(2 * np.pi * 6.3 * t)  # flutter
    src = np.clip(t - d - depth_ms / 1000, 0, (n - 1) / SR) * SR
    return np.stack([np.interp(src, np.arange(n), x[:, c]) for c in range(2)], axis=1)


# ---------------------------------------------------------------------------------------------
# Bed: hum, singing static, whir, grains, crackle, hiss
# ---------------------------------------------------------------------------------------------

def drone(n: int, rng: np.random.Generator) -> np.ndarray:
    """A soft sustained drone: a constant B + F# floor, plus the root, fifth and ninth of each
    chord, swelling in and crossfading slowly from bar to bar (tape-organ / bowed feel)."""
    t = np.arange(n) / SR
    out = np.zeros((n, 2))

    def voice(freq: float, env: np.ndarray, bright: float) -> np.ndarray:
        x = np.zeros(n)
        for k, a in ((1, 1.0), (2, 0.45 * bright), (3, 0.22 * bright), (4, 0.1 * bright)):
            for det in (-0.0025, 0.0025):
                ph = rng.uniform(0, 2 * np.pi)
                vib = 1 + 0.0012 * np.sin(2 * np.pi * rng.uniform(0.07, 0.15) * t + ph)
                x += a * np.sin(2 * np.pi * freq * k * (1 + det) * np.cumsum(vib) / SR + ph)
        return x * env

    # Floor: B2 and F#3 all the way through, breathing slowly.
    floor = 0.6 + 0.4 * slow_lfo(n, 31.0, rng)
    out += pan(voice(hz(m('B2')), floor, 0.6), -0.3)
    out += pan(voice(hz(m('F#3')), 0.6 * (0.5 + 0.5 * slow_lfo(n, 43.0, rng)), 0.5), 0.3)
    # Chord tones: each bar's root (up an octave), fifth and ninth, with a slow swell.
    bar_i = 0
    for _l, prog, *_ in FORM:
        for chord in prog:
            notes = [m(x) for x in CHORDS[chord]]
            root = notes[0] + 12 if notes[0] < m('E2') else notes[0]
            tones = [root, root + 7, root + 14]
            t0 = bar_i * BAR
            env = np.clip((t - t0 + 0.8) / (BAR * 0.5), 0, 1) * np.clip((t0 + BAR + 1.6 - t) / 1.6, 0, 1)
            env = np.sin(env * np.pi / 2) ** 2
            for i, tone in enumerate(tones):
                out += pan(voice(hz(tone), env * (0.5 if i else 0.7), 0.4), (-0.5, 0.5, 0.0)[i])
            bar_i += 1
    b, a = signal.butter(2, 1400 / (SR / 2))
    return signal.lfilter(b, a, out, axis=0) / 4.0


def slow_lfo(n: int, period_s: float, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(n) / SR
    return 0.5 + 0.5 * np.sin(2 * np.pi * t / period_s + rng.uniform(0, 2 * np.pi))


def level_curve(n: int) -> np.ndarray:
    """Bed level per section (smoothed)."""
    pts_t, pts_v = [], []
    bar_i = 0
    for _l, prog, _m, _a, _d, bed in FORM:
        pts_t += [bar_i * BAR, (bar_i + len(prog)) * BAR]
        pts_v += [bed, bed]
        bar_i += len(prog)
    t = np.arange(n) / SR
    curve = np.interp(t, pts_t, pts_v)
    k = int(3.0 * SR)
    win = np.hanning(k)
    win /= win.sum()
    return np.convolve(np.pad(curve, (k, k), mode='edge'), win, mode='same')[k:-k]


def hum(n: int, rng: np.random.Generator) -> np.ndarray:
    t = np.arange(n) / SR
    f = hz(m('B1'))
    wob = 1 + 0.0015 * np.sin(2 * np.pi * 0.13 * t)
    ph = 2 * np.pi * f * np.cumsum(wob) / SR
    x = (0.45 * np.sin(ph) + 0.6 * np.sin(2 * ph + 0.3) + 0.3 * np.sin(3 * ph + 1.1)
         + 0.18 * np.sin(4 * ph) + 0.1 * np.sin(6 * ph + 0.7))
    x = np.tanh(1.8 * x) * 0.4
    # Fifth above, fading in and out.
    x += 0.12 * np.sin(2 * np.pi * hz(m('F#2')) * t) * slow_lfo(n, 23.0, rng)
    # A little bit-crush grit, mixed low.
    crushed = np.round(x * 24) / 24
    x = 0.8 * x + 0.2 * crushed
    x *= 0.6 + 0.4 * slow_lfo(n, 17.0, rng)
    return np.stack([x, np.roll(x, int(0.011 * SR))], axis=1)


def comb_static(n: int, freq: float, rng: np.random.Generator, fb: float = 0.985) -> np.ndarray:
    """Noise through a feedback comb tuned to freq: static that sings a pitch."""
    d = int(round(SR / freq))
    noise = rng.standard_normal(n)
    b, a = signal.butter(2, [300 / (SR / 2), 5000 / (SR / 2)], btype='band')
    noise = signal.lfilter(b, a, noise)
    a_c = np.zeros(d + 1)
    a_c[0] = 1
    a_c[d] = -fb
    y = signal.lfilter([1 - fb], a_c, noise)
    # Crackly amplitude: random-walk gate.
    gate = np.repeat(rng.random(n // 2205 + 1), 2205)[:n]
    gate = signal.lfilter([0.02], [1, -0.98], gate)
    return y * (0.3 + gate)


def whir(n: int, rng: np.random.Generator) -> np.ndarray:
    """Band-passed noise whose centre sweeps slowly, processed in blocks."""
    out = np.zeros((n, 2))
    block = 4096
    t_blocks = np.arange(0, n, block) / SR
    centre = 900 * 2 ** (1.6 * np.sin(2 * np.pi * t_blocks / 41.0) + 0.4 * np.sin(2 * np.pi * t_blocks / 9.7))
    for c in range(2):
        noise = rng.standard_normal(n)
        zi = None
        sos_prev = None
        for bi, s in enumerate(range(0, n, block)):
            f = float(np.clip(centre[bi] * (1.03 if c else 0.97), 120, 9000))
            sos = signal.butter(2, [f / 1.25 / (SR / 2), min(0.98, f * 1.25 / (SR / 2))],
                                btype='band', output='sos')
            if zi is None or sos_prev is None:
                zi = signal.sosfilt_zi(sos) * 0
            seg, zi = signal.sosfilt(sos, noise[s:s + block], zi=zi)
            out[s:s + block, c] = seg
            sos_prev = sos
    # Rotor flutter.
    t = np.arange(n) / SR
    out *= (0.75 + 0.25 * np.sin(2 * np.pi * 7.5 * t))[:, None]
    return out


def grains(piano: np.ndarray, rng: np.random.Generator, per_sec: float = 9.0) -> np.ndarray:
    """Scatter windowed, pitch-shifted grains of the piano around itself: a smeared halo."""
    n = len(piano)
    out = np.zeros_like(piano)
    count = int(n / SR * per_sec)
    mono = piano.mean(axis=1)
    for _ in range(count):
        g_len = int(rng.uniform(0.06, 0.32) * SR)
        src = int(rng.uniform(0, n - g_len * 2 - 1))
        ratio = rng.choice([0.5, 1.0, 1.0, 2.0, 1.5])
        need = int(g_len * ratio) + 2
        if src + need >= n:
            continue
        seg = mono[src:src + need]
        g = np.interp(np.arange(g_len) * ratio, np.arange(need), seg)
        g *= np.hanning(g_len)
        dst = src + int(rng.uniform(0.1, 2.5) * SR)
        if dst + g_len >= n:
            continue
        p = rng.uniform(-0.9, 0.9)
        out[dst:dst + g_len] += pan(g, p) * rng.uniform(0.4, 1.0)
    # Occasional digital stutter: a 40-90 ms slice repeated a few times.
    for _ in range(int(n / SR / 14)):
        L = int(rng.uniform(0.04, 0.09) * SR)
        s = int(rng.uniform(0, n - L * 8))
        sl = out[s:s + L].copy() * np.hanning(L)[:, None]
        for r in range(rng.integers(3, 7)):
            out[s + r * L:s + (r + 1) * L] += sl * (0.8 ** r)
    b, a = signal.butter(2, 5500 / (SR / 2))
    return signal.lfilter(b, a, out, axis=0)


def crackle(n: int, rng: np.random.Generator) -> np.ndarray:
    x = np.zeros((n, 2))
    pops = rng.random((n, 2)) < 7.0 / SR
    x[pops] = rng.standard_normal(pops.sum()) * rng.random(pops.sum()) ** 3
    b, a = signal.butter(2, [800 / (SR / 2), 7000 / (SR / 2)], btype='band')
    x = signal.lfilter(b, a, x, axis=0)
    hiss = rng.standard_normal((n, 2))
    # Pink-ish tilt.
    hiss = signal.lfilter([0.049922035, -0.095993537, 0.050612699, -0.004408786],
                          [1, -2.494956002, 2.017265875, -0.522189400], hiss, axis=0)
    hb, ha = signal.butter(1, 2500 / (SR / 2), btype='high')
    hiss = signal.lfilter(hb, ha, hiss, axis=0)
    return 3.0 * x + 0.35 * hiss


# ---------------------------------------------------------------------------------------------
# Space and master
# ---------------------------------------------------------------------------------------------

def reverb_ir(seconds: float, rt60: float, rng: np.random.Generator, dark: float) -> np.ndarray:
    n = int(seconds * SR)
    t = np.arange(n) / SR
    env = np.exp(-6.9 * t / rt60)
    ir = rng.standard_normal((n, 2)) * env[:, None]
    # Darken over time: blend toward a low-passed copy as the tail grows.
    b, a = signal.butter(1, dark / (SR / 2))
    lp = signal.lfilter(b, a, ir, axis=0)
    w = np.clip(t / (rt60 * 0.5), 0, 1)[:, None]
    ir = ir * (1 - w) + lp * w * 2.2
    pre = int(0.025 * SR)
    ir = np.concatenate([np.zeros((pre, 2)), ir])
    return ir / np.sqrt((ir ** 2).sum(axis=0))


def convolve(x: np.ndarray, ir: np.ndarray) -> np.ndarray:
    return np.stack([signal.fftconvolve(x[:, c], ir[:, c])[: len(x)] for c in range(2)], axis=1)


def soft_clip(x: np.ndarray) -> np.ndarray:
    return np.tanh(x * 1.1) / np.tanh(1.1)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('--seed', type=int, default=7)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)

    bars = sum(len(p) for _l, p, *_ in FORM)
    loop_len = bars * BAR
    xfade = 6.0
    total = loop_len + xfade
    n = int(total * SR)
    print(f'{bars} bars at {BPM} bpm = {loop_len:.1f} s loop')

    piano, events = render_piano(total, rng)
    piano = tape_wow(piano, rng)
    print(f'piano: {len(events)} notes')

    lvl = level_curve(n)[:, None]
    hum_l = 0.3 * hum(n, rng) * lvl
    bed = (0.05 * np.stack([comb_static(n, hz(m('B2')), rng), comb_static(n, hz(m('B2')), rng)], 1)
           + 0.035 * np.stack([comb_static(n, hz(m('F#3')), rng), comb_static(n, hz(m('F#3')), rng)], 1)
           * slow_lfo(n, 29.0, rng)[:, None]
           + 0.05 * whir(n, rng) * slow_lfo(n, 37.0, rng)[:, None])
    bed *= lvl
    halo = grains(piano, rng)
    pad = drone(n, rng)
    dust = crackle(n, rng)

    hall = reverb_ir(7.0, 5.5, rng, dark=2500)
    room = reverb_ir(2.0, 1.2, rng, dark=5000)
    piano_n = piano / (np.abs(piano).max() + 1e-9)
    halo_n = halo / (np.abs(halo).max() + 1e-9)
    dry = 0.62 * piano_n + 0.10 * (bed + hum_l) + 0.11 * pad
    hb, ha = signal.butter(2, 150 / (SR / 2), btype='high')
    send = lambda x: signal.lfilter(hb, ha, x, axis=0)  # noqa: E731
    wet = (convolve(send(0.5 * piano_n + 0.6 * halo_n * (0.4 + lvl)), hall) * 0.85
           + convolve(0.4 * piano_n, room) * 0.35
           + convolve(send(bed), hall) * 0.25
           + convolve(send(pad), hall) * 0.22)
    mix = dry + wet + 0.07 * dust

    # Gentle tilt: tame the extreme lows, a touch of air.
    b, a = signal.butter(2, 45 / (SR / 2), btype='high')
    mix = signal.lfilter(b, a, mix, axis=0)

    # Seamless loop: equal-power crossfade of the tail into the head.
    L = int(loop_len * SR)
    X = int(xfade * SR)
    th = np.linspace(0, np.pi / 2, X)[:, None]
    head = mix[:X] * np.sin(th) + mix[L:L + X] * np.cos(th)
    mix = np.concatenate([head, mix[X:L]])

    mix = mix / np.abs(mix).max() * 0.9
    mix = soft_clip(mix) * 0.95
    pcm = (np.clip(mix, -1, 1) * 32767).astype('<i2')
    with wave.open(args.out, 'wb') as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    print(f'wrote {args.out}')


if __name__ == '__main__':
    main()
