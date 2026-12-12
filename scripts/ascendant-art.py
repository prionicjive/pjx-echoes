"""
Ascendant orb art (#207): the player's orb after a cave's last Stalker dies, as a 64 px grey frame for tinting. A solid
core, a clear gap, and a thin halo ring around it (an eclipse / halo silhouette, unlike the plain disc of player.png). Drawn at
player.ascendant.json's sprite size (1.5 m), so the core is about the body's size and the ring sits outside it.
Run with `python3 scripts/ascendant-art.py <out dir> [sprites.png]` (Pillow + numpy). With a spritesheet path it also
pastes the frame into its free cell (192, 384), the cell sprites.json names `player_ascendant.png`. Deterministic.
"""
import sys
from PIL import Image
import numpy as np

OUT = sys.argv[1] if len(sys.argv) > 1 else '.'
SHEET = sys.argv[2] if len(sys.argv) > 2 else None
N, SS = 64, 8
S = N * SS
yy, xx = np.mgrid[0:S, 0:S] + 0.5
rad = np.hypot(xx - S / 2, yy - S / 2) / (S / 2)

def band(r0, r1, soft=0.02):
    return np.clip((rad - r0) / soft + 0.5, 0, 1) * np.clip((r1 - rad) / soft + 0.5, 0, 1)

core = band(-1, 0.6)
# Inner shading: the core is brightest at its centre (white) and a touch dimmer at its rim, so a tint reads as a sphere
core_lum = 1.0 - 0.18 * np.clip(rad / 0.6, 0, 1) ** 2
# Halo ring
ring = band(0.8, 0.95)
lum = np.where(core > 0, core_lum, 0.8)  # the ring a shade under the core, so the bloom keeps them apart
alpha = np.maximum(core, ring * 0.9)
rgba = np.stack([lum, lum, lum, alpha], -1)
im = Image.fromarray((np.clip(rgba, 0, 1) * 255).astype(np.uint8), 'RGBA').resize((N, N), Image.LANCZOS)
im.save(OUT + '/player_ascendant.png')
if SHEET:
    sheet = Image.open(SHEET).convert('RGBA')
    sheet.paste(im, (192, 384))
    sheet.save(SHEET)
