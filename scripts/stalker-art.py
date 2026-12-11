"""
Stalker look art: draws the Void Stalker silhouette (`stalker_void.png`) as a 64 px grey frame for tinting, in the same
way as scripts/sentry-art.py (#187) draws the Sentry looks. Run with `python3 scripts/stalker-art.py <out dir>`
(Pillow + numpy), then paste the PNG into its 64 px cell of public/assets/spritesheets/sprites.png (see sprites.json).
Seeded: re-running draws the same art.

The Void Stalker keeps the default Stalker's body (a 0.35 m circle): the frame is drawn so that circle sits at the
bottom of the rim's thorns (`VALLEY`), with the thorns reaching past it. It prints the sprite width that makes it so.
"""
import sys
import math, random
from PIL import Image, ImageFilter
import numpy as np

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
SS = 4  # supersample
N = 64
S = N * SS
PAD = 2  # px of the 64 px frame left clear at the edge

def noise2(w, h, scale, seed, octaves=4):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        s = scale * (2 ** o)
        g = rng.random((int(s) + 2, int(s) + 2))
        img = Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        out += amp * np.asarray(img) / 255.0
        tot += amp; amp *= 0.5
    return out / tot

yy, xx = np.mgrid[0:S, 0:S]
cx = cy = S / 2
ang = np.arctan2(yy - cy, xx - cx)
half = S / 2 - PAD * SS
rad = np.hypot(xx - cx, yy - cy) / half  # 1 = the outermost thorn tip

# ---- Rim: eleven uneven thorns curling one way (it reads as turning), valleys at VALLEY ----
random.seed(184)
K = 11
VALLEY = 0.8
thorns = [(i / K * 2 * math.pi + random.uniform(-0.15, 0.15), random.uniform(0.86, 1.0), random.uniform(0.09, 0.16))
          for i in range(K)]
def rim_r(a):
    r = VALLEY
    for a0, tip, width in thorns:
        d = (a - a0 + math.pi) % (2 * math.pi) - math.pi
        # hooked: steep on the leading side, long on the trailing one
        w = width * (0.55 if d > 0 else 1.6)
        r = max(r, VALLEY + (tip - VALLEY) * math.exp(-(d / w) ** 2))
    return r
edge = np.vectorize(rim_r)(ang) * (0.97 + 0.04 * noise2(S, S, 8, 11))
inside = np.clip((edge - rad) * 18, 0, 1)

# ---- Body: a black core; cracks of light run out from it into a burning rim ----
t = np.clip(rad / edge, 0, 1)  # 0 at the centre, 1 at the edge
glow = np.clip((t - 0.68) / 0.3, 0, 1) ** 1.6
cracks = np.abs(noise2(S, S, 6, 12) - 0.5) * 2  # 0 on the crack lines
crack = np.clip(1 - cracks * 7, 0, 1) * np.clip((t - 0.5) / 0.35, 0, 1)
ember = noise2(S, S, 5, 13)
lum = np.clip(0.02 + glow * (0.55 + 0.6 * ember) + 0.55 * crack, 0, 1)
# a thin bright lip where the maw opens (just inside the valley), so the rim reads at a glance
lip = np.exp(-((t - 0.86) / 0.04) ** 2) * 0.5
lum = np.clip(lum + lip, 0, 1) * inside
alpha = inside * np.clip(0.88 + 0.12 * glow, 0, 1)

im = Image.fromarray((np.stack([lum, lum, lum, alpha], -1) * 255).astype(np.uint8), 'RGBA').resize((N, N), Image.LANCZOS)
im.save(OUT + '/stalker_void.png')

BODY_RADIUS = 0.35  # meters, stalker.json's circle
unit = (N / 2 - PAD) / (N / 2)  # outline unit -> half the frame
print(f'sprite width for the body circle at the valleys: {2 * BODY_RADIUS / (VALLEY * unit):.3f} m')
