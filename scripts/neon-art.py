"""
Neon vector look art (#187 follow-up, owner 2026-12-11): the Watcher and the Maw as glowing vector line art (white-hot
line cores in a grey glow, so the look's tint colours them), plus two line particles. 64 px frames.
Run `python3 scripts/neon-art.py <out dir>` (Pillow + numpy); frames are pasted into the spritesheet's bottom row.
"""
import math, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
N, SS = 64, 8
S = N * SS
C = S / 2

def neon(draw_fn, name, glow=1.0):
    core = Image.new('L', (S, S), 0)
    draw_fn(ImageDraw.Draw(core))
    small = core.resize((N, N), Image.LANCZOS)
    g1 = small.filter(ImageFilter.GaussianBlur(1.2))
    g2 = small.filter(ImageFilter.GaussianBlur(2.5))
    a = np.asarray(small) / 255.0
    glowv = np.clip(np.asarray(g1) / 255.0 * 0.9 * glow + np.asarray(g2) / 255.0 * 0.5 * glow, 0, 1)
    lum = np.clip(a + glowv * 0.35, 0, 1)
    alpha = np.clip(np.maximum(a, glowv), 0, 1)
    # keep a 1 px clear border (no bleeding into neighbours on the sheet)
    alpha[[0, -1], :] = 0; alpha[:, [0, -1]] = 0
    rgba = np.stack([lum, lum, lum, alpha], -1)
    Image.fromarray((rgba * 255).astype(np.uint8), 'RGBA').save(f'{OUT}/{name}.png')

W = int(1.4 * SS)  # line width in supersampled px (about 1.4 px at 64 px: a crisp neon core)

def watcher(d):
    random.seed(11)
    r = S * 0.44
    for k in range(10):  # broken outer ring
        a0 = k * 36 + 6
        d.arc([C - r, C - r, C + r, C + r], a0, a0 + 24, fill=255, width=W)
    r2 = S * 0.34
    d.arc([C - r2, C - r2, C + r2, C + r2], 0, 360, fill=200, width=W)
    pts = []
    for t in range(0, 361, 4):  # almond eye, as chords (never a stroked arc in game, but this is baked art)
        a = math.radians(t)
        pts.append((C + S * 0.27 * math.cos(a), C + S * 0.13 * math.sin(a) * abs(math.sin(a)) ** 0.2))
    d.line(pts, fill=255, width=W)
    d.polygon([(C, C - S * 0.11), (C + S * 0.035, C), (C, C + S * 0.11), (C - S * 0.035, C)], fill=255)

def maw(d):
    random.seed(12)
    n = 11
    outer, inner = [], []
    for i in range(n * 2):
        a = i / (n * 2) * 2 * math.pi
        ro = S * (0.44 if i % 2 else 0.38)
        outer.append((C + ro * math.cos(a), C + ro * math.sin(a)))
    d.line(outer + outer[:1], fill=255, width=W)
    for i in range(n):  # teeth pointing in
        a = (i + 0.5) / n * 2 * math.pi
        b0, b1 = a - 0.16, a + 0.16
        ri = S * 0.27
        tip = S * random.uniform(0.1, 0.16)
        d.line([(C + ri * math.cos(b0), C + ri * math.sin(b0)), (C + tip * math.cos(a), C + tip * math.sin(a)),
                (C + ri * math.cos(b1), C + ri * math.sin(b1))], fill=230, width=W)
    r = S * 0.27
    d.arc([C - r, C - r, C + r, C + r], 0, 360, fill=170, width=W)
    d.rectangle([C - S * 0.02, C - S * 0.06, C + S * 0.02, C + S * 0.06], fill=255)

def spark(d):
    d.line([(S * 0.12, C), (S * 0.88, C)], fill=255, width=W * 2)

def ring(d):
    r = S * 0.4
    d.arc([C - r, C - r, C + r, C + r], 0, 360, fill=255, width=W * 2)

neon(watcher, 'watcher_vector')
neon(maw, 'maw_vector')
neon(spark, 'neon_spark', glow=1.2)
neon(ring, 'neon_ring', glow=1.2)
print('ok')
