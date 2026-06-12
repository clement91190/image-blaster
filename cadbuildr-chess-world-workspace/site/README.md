# GitHub Pages chess world output

This directory is the static output target for the CADBuildr chess + image-blaster world demo.

## Preview locally

```sh
python3 -m http.server 4173 --directory site
```

Then open http://127.0.0.1:4173.

## Asset layout

- `assets/world/forest-world.glb`: web-hostable forest world asset for the scene.
- `assets/chess/table.glb`, `chair.glb`, `board.glb`: generated CAD-style scene assets.
- `assets/chess/pieces/*.glb`: generated chess pieces based on the CADBuildr chess library profiles.

## Regenerate assets

```sh
node ../scripts/generate-assets.mjs
```

The generator is checked in so the page is not a screenshot-only mock: it creates the GLB assets loaded by `viewer.js`.
