"""
Entity polish art (#200): grey 64 px frames for tinting, so each entity keeps its colour (the tint) and gains shape
inside it. Drawn bold, since a 1 m entity is only 16 px at zoom 1 (29 px at the masked zoom 1.8).
  exit_portal.png    rounded square rim, an inner frame and a bright core: a doorway with depth
  gate_lattice.png   rounded square rim with an X lattice over a dim membrane: neighbouring tiles read as one fence
  switch_core.png    a notched ring around a bright core: a button to press
  torch_lantern.png  the hexagon ring of torch.png around a soft lit core: a lantern
Run with `python3 scripts/entity-art.py <out dir> [sprites.png]` (Pillow + numpy). With a spritesheet path it pastes the
frames into the row at y 576 (sprites.json names them). Deterministic.
"""
import sys
from PIL import Image
import numpy as np

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
SHEET = sys.argv[2] if len(sys.argv) > 2 else None
N, SS = 64, 8
S = N * SS
yy, xx = (np.mgrid[0:S, 0:S] + 0.5) / (S / 2) - 1  # -1..1
rad = np.hypot(xx, yy)
ang = np.arctan2(yy, xx)

def smooth(d, soft=0.025):
    """1 inside (d < 0), 0 outside, with a soft edge."""
    return np.clip(0.5 - d / soft, 0, 1)

def rounded_box(h, r):
    """Signed distance to a rounded square of half-size h and corner radius r."""
    qx, qy = np.abs(xx) - h + r, np.abs(yy) - h + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r

def hexagon(r):
    """Signed distance to a flat-sided hexagon of inradius r."""
    k = np.array([-0.8660254, 0.5, 0.57735027])
    px, py = np.abs(xx), np.abs(yy)
    d = 2 * np.minimum(k[0] * px + k[1] * py, 0)
    px, py = px - d * k[0], py - d * k[1]
    cx = np.clip(px, -k[2] * r, k[2] * r)
    return np.hypot(px - cx, py - r) * np.sign(py - r)

def frame(lum, alpha):
    rgba = np.stack([lum, lum, lum, alpha], -1)
    return Image.fromarray((np.clip(rgba, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((N, N), Image.LANCZOS)

def exit_portal():
    outer = smooth(rounded_box(0.94, 0.22))
    rim = outer * (1 - smooth(rounded_box(0.76, 0.14)))
    inner = smooth(rounded_box(0.6, 0.1)) * (1 - smooth(rounded_box(0.46, 0.06)))
    core = smooth(rad - 0.26)
    glow = outer * np.clip(1 - rad / 0.9, 0, 1) ** 1.5  # the doorway lit from inside
    lum = np.maximum.reduce([rim * 1.0, inner * 0.85, core * 1.0, glow * 0.55])
    alpha = np.maximum.reduce([rim, inner, core, outer * (0.35 + 0.5 * glow)])
    return frame(np.where(alpha > 0, lum / np.maximum(alpha, 1e-6), 0), alpha)

def gate_lattice():
    outer = smooth(rounded_box(0.96, 0.16))
    rim = outer * (1 - smooth(rounded_box(0.8, 0.1)))
    diag = np.minimum(np.abs(xx - yy), np.abs(xx + yy)) / np.sqrt(2)
    lattice = outer * smooth(diag - 0.07)
    lum = np.maximum.reduce([rim * 1.0, lattice * 0.9, outer * 0.42])
    return frame(lum, outer)

def switch_core():
    ring = smooth(rad - 0.92) * (1 - smooth(rad - 0.74))
    notches = (np.abs(((ang + np.pi / 4) % (np.pi / 2)) - np.pi / 4) < 0.16)  # four gaps at the diagonals
    ring = ring * np.where(notches, 0, 1)
    core = smooth(rad - 0.5)
    shade = 1 - 0.25 * np.clip(rad / 0.5, 0, 1) ** 2  # brightest at the centre, so the tint reads as a dome
    lum = np.maximum(ring * 0.9, core * shade)
    alpha = np.maximum(ring, core)
    return frame(lum, alpha)

def torch_lantern():
    ring = smooth(hexagon(0.9)) * (1 - smooth(hexagon(0.62)))
    fill = smooth(hexagon(0.62))
    core = smooth(rad - 0.2)
    glow = np.clip(1 - rad / 0.62, 0, 1) ** 2
    lum = np.maximum.reduce([ring, core, fill * (0.3 + 0.7 * glow)])
    alpha = np.maximum.reduce([ring, core, fill * (0.25 + 0.75 * glow)])
    return frame(lum, alpha)

FRAMES = [('exit_portal.png', exit_portal), ('gate_lattice.png', gate_lattice),
          ('switch_core.png', switch_core), ('torch_lantern.png', torch_lantern)]
ROW_Y = 576

images = [(name, fn()) for name, fn in FRAMES]
for name, im in images:
    im.save(OUT + '/' + name)
if SHEET:
    sheet = Image.open(SHEET).convert('RGBA')
    if sheet.height < ROW_Y + N:
        grown = Image.new('RGBA', (sheet.width, ROW_Y + N), (0, 0, 0, 0))
        grown.paste(sheet, (0, 0))
        sheet = grown
    for i, (_, im) in enumerate(images):
        sheet.paste(im, (i * N, ROW_Y))
    sheet.save(SHEET)
