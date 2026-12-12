Background music (streamed, loops). Files of 1-10 MB are fine: they stream, they are not
decoded into memory, and they are not fetched until the first tap / click / key press.

  main.mp3     Looping background track

main.mp3 is original: "Echoes (main theme)", B minor, 50 bpm, 32 bars (~2:34), a slow felt piano
over a drone and a hum / static bed. Every sound in it is synthesized by scripts/music/compose.py (no
samples, no third-party audio), so the project owns it outright. To re-render it:

  python3 scripts/music/compose.py /tmp/theme.wav --seed 7      # needs numpy + scipy
  ffmpeg -i /tmp/theme.wav -af volume=-1.6dB -codec:a libmp3lame -q:a 2 public/audio/music/main.mp3

The tail is crossfaded into the head, so the file loops without a seam. Its key matches the
SFX key (AudioConfig). Replacing the file: bump MUSIC_CACHE in src/sw.ts.

Use .mp3 (plays in every browser). .ogg is tried only as a second choice, so an .ogg-only
file works in Chrome/Firefox but NOT in Safari/iOS. A missing file is fine: the game logs
one warning and stays silent.

Volume and level-transition ducking: src/config/AudioConfig.ts
M mutes/unmutes (saved across refreshes).
