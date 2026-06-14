# Forest world asset

This checked-in `forest-world.glb` is the local preview fallback for the CADBuildr chess demo.

When `WORLD_LABS_API_KEY` is available, run:

```sh
node .claude/scripts/cadbuildr/prototype-mcp.mjs chess-demo --dry-run --generate-world --world forest-chess-world
```

The bridge will call image-blaster's World Labs Marble helper and replace `forest-world.glb` with the latest `worlds/forest-chess-world/output/world/*-world.glb` collider mesh.
