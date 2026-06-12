# GitHub Pages chess world output

This directory is the static output target for the CADBuildr chess + image-blaster world demo.

## Preview locally

```sh
python3 -m http.server 4173 --directory site
```

Then open http://127.0.0.1:4173.

## Asset layout

- `assets/world/`: World Labs/image-blaster world files copied from `../../worlds/forest-chess-world/output/world/`.
- `assets/chess/table.glb`, `chair.glb`, `board.glb`: CADBuildr exports.
- `assets/chess/pieces/*.glb`: CADBuildr chess piece exports.

The checked-in page has procedural placeholders, so it is viewable before Prototype exports GLBs. When GLBs are present, `viewer.js` loads them automatically.
