# Entity editor and entity look files (#191)

Every entity's look lives in one hand-editable JSON file per type, `src/config/entities/<type>.json`. The game
imports them (`EntityLooks`, validated by the pure `parseEntityLook`), and `EntitiesConfig` turns each into the preset
the entity classes already use. `Config.Player.radius`, `Config.Sentry.color`, `Config.Torch.width` and the Stalker's
`StalkerConfig.color` / `radius` are read from the same files, so an edit reaches the trail sizes and tints too.

## The file

```json
{
  "sprite": { "texture": "sentry.png", "width": 0.5, "height": 0.5, "tint": "#bb32ff" },
  "light": { "baseRadius": 4, "radiusVariance": 2, "baseAlpha": 0.5, "alphaVariance": 0.4, "numRays": 180,
             "startColor": "#bb32ff", "endColor": "#6e00a5", "flickerAlphaDuration": 0.5, "...": "..." },
  "particleEffect": "SentryTrail",
  "body": {
    "density": 1, "friction": 0, "restitution": 1, "linearDamping": 0, "fixedRotation": false,
    "shapes": [
      { "shape": "circle", "radius": 0.25 },
      { "shape": "box", "width": 0.4, "height": 0.1, "x": 0, "y": 0.2, "angle": 15 },
      { "shape": "polygon", "points": [[0, -0.3], [0.3, 0.2], [-0.3, 0.2]] }
    ]
  }
}
```

- Sizes are meters, colours `"#rrggbb"`, angles degrees. Shape positions are relative to the entity's center, +y down.
- `light: null` means no light (the player must have one: it is their health). `particleEffect` is a preset name from
  `ParticleEffectsConfig`, or `null`.
- `body.shapes` is a list: one Planck fixture per shape, so an entity can be any outline. A polygon must be convex with
  3 to 8 points; a dented outline is several polygons. Leave `shapes` out and the body is the sprite's size (a circle
  for the Player, Sentry and Stalker, a box for the rest).
- A non-circle body turns when it hits things: set `fixedRotation` to stop that. Dynamic entities draw their sprite at
  the body's angle.
- What decides gameplay stays in code, in `ENTITY_BODY_RULES` (`EntitiesConfig`): static or dynamic, sensor, and the
  collision category / mask bits (every pair those let touch needs a `CONTACT_RULES` row).
- A typo fails at load with the file and field named (`EntityLookError`), and in `EntityLook.test.ts`.

## Looks: the game's file and named looks

`<type>.json` is the look the game plays. Named looks sit beside it as `<type>.<name>.json`, same format:
`<type>.default.json` keeps each entity's look from before any editing (2026-12-11), and other names are alternatives
(the Sentry candidates from #187, for example). The game reads only `<type>.json`; the editor lists them all.

Entity polish (#200, 2026-12-12): the exit, gate, switch and torch play new grey frames that keep their tints
(`exit_portal.png`, `gate_lattice.png`, `switch_core.png`, `torch_lantern.png`, drawn by `scripts/entity-art.py` into
the spritesheet's last row), brighter, steadier lights, glowing (additive) idle particles, and the exit gains idle
motes (`ExitMotes`). Their `.default.json` files still hold the looks from before.

## The editor: `/entities.html`

`npm run dev`, then http://localhost:5173/entities.html (`?entity=sentry` opens one directly). Pick an entity on the
left; the right column has its fields and, below them, the file itself (edit either; Ctrl/Cmd+Enter applies the JSON).

- **Preview:** the entity built with the game's own parts (atlas sprite, `DynamicLight` through `LightRenderPipeline`
  into a lightmap with walls casting shadows, its `ParticleEffect`, a Planck body from `PhysicsUtils.createBody`, the
  game's Bloom + CRT) in a small walled room. Drag the entity or the blue ball (the player's size) to fling it; Kick and
  Throw ball do it for you. Shape outlines turn white while touching something. The preview ignores collision filters
  and sensors, so every shape can be tested against the walls and the ball. Static entities move in the preview only.
- **Edit shapes:** holds the entity still, zooms in and shows handles: drag polygon points, or a circle / box center.
  Trace sprite adds a convex polygon around the frame's visible pixels. The wheel zooms.
- **Looks:** pick the game's file or a named look. Save as new look copies the current fields into `<type>.<name>.json`;
  Use in game copies a named look into `<type>.json` (then Save). `?entity=sentry&look=default` opens one directly.
- **Save** writes the open file (`src/config/entities/<type>.json` or a named look) through the dev server's `/__editor/save` route
  (`scripts/editorSave.mjs`, shared with the particle editor). A deployed build has no such route: use Copy JSON or
  Download. An orange dot marks entities with unsaved changes; Revert goes back to the file on disk.
- **Particle effect:** pick a preset; its link opens it in the particle editor (`/particles.html?effect=<name>`).

Overrides the editor can't show: in play the skin colours the player, and the exit pair's colour tints a switch and its
gates.
