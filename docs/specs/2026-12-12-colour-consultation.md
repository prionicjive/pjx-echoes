# Colour consultation (2026-12-12)

Audit of every LIDAR gradient and entity colour, judged by hue ownership, perceptual distance (OKLab ΔE, OKLCH hue)
and how much of the screen each hue family takes. Visual report with swatches, a hue wheel, measured screen area and
in-game comparisons: https://claude.ai/artifact/V5UpBRDDtZs8bi1Z3BKGSn (owner's link).

## Hue owners

| Owner | Colour | OKLCH hue |
| --- | --- | --- |
| Stalker | `#d0102a` (glow `#ff2050`) | 24° |
| Torch | `#dfb503` | 92° |
| Exit | `#2ddf03` | 141° |
| Player (Cool Cyan) | `#32ddff` | 215° |
| Sentry | `#bb32ff` | 311° |

Free gaps: ~45° (tangerine), ~270° (indigo), ~346° (orchid) and the near-whites. Under about ΔE 0.15 two colours read
as the same family.

## Findings

- **The LIDAR was louder than what it reveals.** The full-chroma rainbow (`#ffaa00` → `#aaff00` → `#00ff88` →
  `#0044ff`) was about 60% of the colour weight in masked play and sat on the torch (ΔE 0.06), exit (0.11), player and
  gate hues.
- **Red was not exclusive.** The torch light faded to rose `#ab3347` (3° of hue from the Stalker glow); in Full Sight,
  red was the largest colour family (26% of the weight), almost none of it Stalkers.
- **12 of the 16 exit group colours read as an entity** (Light Green ΔE 0.03 from the exit, Red and Pink as Stalkers,
  Cyan as the player). A cave has at most 3 exit groups.

## Changes (owner's pick: Indigo sonar)

- LIDAR: `LIDAR_PALETTES.indigo` `#dfe4ff` → `#8fa2ff` → `#4a5cf0` → `#3a2fb0`, distance by lightness. The other
  options stay playable for comparison: `?debug&lidar=tamed|aerial|rainbow` or the `?debug` LIDAR button. To switch,
  change `DEFAULT_LIDAR_PALETTE` in `src/config/LidarPalettes.ts`.
- Torch light end and `TorchRadiance` end: `#ab3347` → ember `#c8741f`.
- Exit group palette (`distinctColors()`): Orchid `#ff96d2`, Tangerine `#ff7a3d`, Pearl `#e6ecff`. One RNG draw per
  group whatever the length, so cave layouts are unchanged (only `skel` hashes moved in the goldens: the colour).

## Kept on purpose

Entity spacing; the small, dark, red Stalker; Sentry violet for the Sentry, its trail, Sentry Echoes and the map reveal;
the Ascendant sonar (now the only saturated scan); the Stalker reveal gradient. Not changed: exit light end `#27ffc3`
(leans toward the player's cyan; exits keep their colours, #200).
