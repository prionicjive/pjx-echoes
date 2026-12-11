"""
Sentry look art (#187): draws the Sentry silhouettes (shard, void) and the wisp particle as 64 px grey frames for
tinting, and prints their collision outlines in unit coordinates (1 = half the frame). Run with
`python3 scripts/sentry-art.py <out dir>` (Pillow + numpy), then paste the PNGs into the free 64 px cells of
public/assets/spritesheets/sprites.png (see sprites.json for the cells used). Seeded: re-running draws the same art.
"""
import sys
import math, random, json
from PIL import Image, ImageFilter
import numpy as np

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
SS = 4  # supersample
N = 64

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

def poly_mask(pts, size):
    from PIL import ImageDraw
    im = Image.new('L', (size, size), 0)
    ImageDraw.Draw(im).polygon([(x, y) for x, y in pts], fill=255)
    return np.asarray(im) / 255.0

def to_px(p, size, pad):
    c = size / 2; r = size / 2 - pad
    return (c + p[0] * r, c + p[1] * r)

def save(rgba_f, path):
    a = np.clip(rgba_f, 0, 1)
    im = Image.fromarray((a * 255).astype(np.uint8), 'RGBA').resize((N, N), Image.LANCZOS)
    im.save(path)
    return im

def edge_dist(mask, iters):
    # rough distance-to-edge inside mask via repeated erosion
    im = Image.fromarray((mask * 255).astype(np.uint8))
    d = np.zeros_like(mask)
    cur = im
    for i in range(iters):
        d += np.asarray(cur) / 255.0
        cur = cur.filter(ImageFilter.MinFilter(3))
    return d / iters

S = N * SS
yy, xx = np.mgrid[0:S, 0:S]
cx = cy = S / 2
ang = np.arctan2(yy - cy, xx - cx)
rad = np.hypot(xx - cx, yy - cy) / (S / 2)

# ---- Shard: 7 uneven spikes, convex core + one triangle per spike (8 fixtures) ----
random.seed(187)
k = 7
outline, inner, tips = [], [], []
for i in range(k):
    a0 = (i / k) * 2 * math.pi + random.uniform(-0.12, 0.12) - math.pi / 2
    a1 = a0 + math.pi / k + random.uniform(-0.1, 0.1)
    ri = 0.4 + random.uniform(-0.04, 0.04)
    rt = random.uniform(0.72, 1.0)
    inner.append((ri * math.cos(a0), ri * math.sin(a0)))
    tips.append((rt * math.cos(a1), rt * math.sin(a1)))
for i in range(k):
    outline += [inner[i], tips[i]]
PAD = 2 * SS
mask = poly_mask([to_px(p, S, PAD) for p in outline], S)
d = edge_dist(mask, 10 * SS)
n = noise2(S, S, 5, 1)
veins = np.abs(noise2(S, S, 7, 2) - 0.5) * 2  # 0 on vein lines
vein = np.clip(1 - veins * 6, 0, 1)
body = 0.42 + 0.35 * n + 0.2 * vein
rim = np.clip(1 - d * 3.2, 0, 1) ** 1.5
lum = np.clip(np.maximum(body, rim), 0, 1) * mask
alpha = mask * np.clip(0.55 + 0.45 * np.maximum(rim, n), 0, 1)
rgba = np.stack([lum, lum, lum, alpha], -1)
save(rgba, OUT + '/sentry_shard.png')
fixtures = [{"shape": "polygon", "points": [[round(x, 3), round(y, 3)] for x, y in inner]}]
for i in range(k):
    tri = [inner[i], tips[i], inner[(i + 1) % k]]
    fixtures.append({"shape": "polygon", "points": [[round(x, 3), round(y, 3)] for x, y in tri]})
# texture draws the outline at (N/2 - 2) px of N/2: the unit outline spans 30/32 of the half-frame
json.dump({"shard": {"unitToHalfFrame": (N / 2 - 2) / (N / 2), "fixtures": fixtures, "outline": [[round(x, 3), round(y, 3)] for x, y in outline]}}, open(OUT + '/shard.json', 'w'), indent=1)

# ---- Void: ragged blob, black core, burning noisy rim ----
random.seed(7)
radii = [random.uniform(0.84, 0.97) for _ in range(8)]
def blob_r(a):
    t = (a % (2 * math.pi)) / (2 * math.pi) * 8
    i = int(t) % 8; f = t - int(t)
    f = f * f * (3 - 2 * f)
    return radii[i] * (1 - f) + radii[(i + 1) % 8] * f
br = np.vectorize(blob_r)(ang + math.pi)  # same sampling as the polygon below
fuzz = noise2(S, S, 6, 3)
edge = br * (0.93 + 0.1 * fuzz)
inside = np.clip((edge - rad) * 14, 0, 1)
swirl = noise2(S, S, 4, 5)
core = np.clip((rad / edge - 0.35) / 0.6, 0, 1) ** 2.2  # 0 in the core, 1 at the rim
lum = np.clip(0.04 + core * (0.6 + 0.6 * swirl), 0, 1) * inside
alpha = inside * np.clip(0.8 + 0.2 * core, 0, 1)
save(np.stack([lum, lum, lum, alpha], -1), OUT + '/sentry_void.png')
poly = []
for i in range(8):
    a = i / 8 * 2 * math.pi - math.pi
    r = blob_r(a + math.pi) * 0.95
    poly.append([round(r * math.cos(a) * (S/2 - 0) / (S/2), 3), round(r * math.sin(a), 3)])
json.dump({"void": {"fixtures": [{"shape": "polygon", "points": poly}]}}, open(OUT + '/void.json', 'w'), indent=1)

# ---- Wisp: soft, torn smoke puff for rotating nebula particles ----
fz = noise2(S, S, 3, 9)
w = np.clip(1 - rad, 0, 1) ** 1.6 * np.clip(fz * 1.8 - 0.35, 0, 1)
stretch = np.exp(-((yy - cy) / (S * 0.22)) ** 2)
a = np.clip(w * (0.5 + 0.8 * stretch), 0, 1)
save(np.stack([np.ones_like(a), np.ones_like(a), np.ones_like(a), a], -1), OUT + '/wisp.png')
print('ok')
