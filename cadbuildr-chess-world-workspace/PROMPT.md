Use CADBuildr's chess-piece examples/library to create a small product-shot scene for GitHub Pages.

Goal:
- Create a wooden table and a chair in CADBuildr.
- Place a CADBuildr chess set on top of the table. Use the CADBuildr chess library/examples for the pieces (king, queen, rook, bishop, knight, pawn) rather than hand-waving simple cylinders.
- Export the table, chair, board, and chess pieces as web-friendly assets (prefer GLB where the Prototype supports it).
- Use the image-blaster world "forest-chess-world" as the surrounding world, ideally a cool forest-like World Labs environment.
- Produce a static web page that can be hosted on GitHub Pages. It should load the image-blaster world and put the CADBuildr chess scene on the table.

Asset contract for ./site:
- World assets: ./site/assets/world/ (copy from ../worlds/forest-chess-world/output/world when available)
- Table: ./site/assets/chess/table.glb
- Chair: ./site/assets/chess/chair.glb
- Board: ./site/assets/chess/board.glb
- Pieces: ./site/assets/chess/pieces/{white,black}-{king,queen,rook,bishop,knight,pawn}.glb
- If GLB export is not available yet, leave the placeholder boxes in ./site/index.html working and document the missing exports in ./site/README.md.

Implementation notes:
- Keep generated CAD source in this workspace.
- Start from cadbuildr_chess_scene.py; it already scaffolds table/chair/board/piece placement and points to the monorepo chess library.
- Prefer a simple static site under ./site with index.html and local assets.
- If the image-blaster world assets are in ../worlds/forest-chess-world, copy or reference only web-hostable local files.
- Make the result self-contained enough to publish to GitHub Pages from the chess CADBuildr repo.
- After each CAD run, use the Prototype MCP screenshot tool to verify the viewer rather than assuming it worked.
