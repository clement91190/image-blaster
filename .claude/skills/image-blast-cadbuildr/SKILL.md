---
name: image-blast-cadbuildr
description: Generate IMAGE-BLAST objects as live parametric CADBuildr geometry (Foundation Python meshed in-browser, no baked GLB) instead of image→mesh. Use when the user wants CAD objects, "blast it with a CADBuildr lib", or exact parametric geometry from a provided CADBuildr library/standard lib.
argument-hint: [world-slug] [object(s) to make] [--lib <git url | local path | pypi spec>]
allowed-tools: Read Write Glob Bash(ls *) Bash(node .claude/scripts/project/project-state.mjs *) Bash(node .claude/scripts/project/show-url.mjs *) Bash(node .claude/scripts/cadbuildr/cad-lib.mjs *) Bash(node .claude/scripts/cadbuildr/cad-object.mjs *) Bash(node .claude/scripts/cadbuildr/prototype-mcp.mjs *) Bash(lsof *)
---

# image-blast-cadbuildr

This is the **CADBuildr geometry path** for an IMAGE-BLAST — the drop-in replacement for `image-blast-3d`
(Hunyuan/Meshy image→mesh). Instead of baking a `.glb`, each object is **parametric CADBuildr Foundation
Python** that the viewer runs in-browser (Pyodide) and meshes live via kernel-api. **No GLB is baked.**

Use it when the user wants CAD objects, exact parametric geometry, or says *"blast it with the lib here:
`<repo/path/pypi>`"*. The library is **whatever the conversation provides** — a git URL, a local path, or a
PyPI spec. **Assume nothing about any specific library**; read the one you were given.

## A CAD object vs a 3D object

| | `image-blast-3d` | this skill |
|---|---|---|
| input | object image | a CADBuildr part (from a lib, or hand-authored Foundation) |
| artifact | baked `.glb` | `<id>.py` only (`object.json` `render: "cad"`) |
| render | `GLTFLoader` | Pyodide → DAG → kernel-api mesh, live |

## Steps

1. **Acquire the library** the user named (skip if they want hand-authored Foundation only). This makes the lib
   importable for the local validation gate AND records it for the browser runtime to micropip-install — at the
   Foundation version the lib itself pins:

   ```bash
   node .claude/scripts/cadbuildr/cad-lib.mjs --source "<git url | local path | pypi spec>" [--ref <branch>] [--import <python.import.path>]
   ```

   Then **read the lib's source** (its part modules) to learn the actual class names and import paths — do not
   guess. For a git/local lib the clone is under `.cadbuildr-libs/<name>/`.

2. **Project + dev server.** Ensure `worlds/<slug>` exists (`project-state.mjs --world <slug>`). Check the
   viewer: `lsof -i :5173 -sTCP:LISTEN -n -P`; if nothing, start it from the repo root.

3. **Author one Foundation `.py` per object.** Import the relevant part from the acquired lib (or write plain
   Foundation), and **end the file with a single `show(<model>)`** — that is how the DAG is captured. Example
   shape (names depend entirely on the lib you read in step 1):

   ```python
   from cadbuildr.foundation import show
   from <the_lib>.<module> import <PartClass>
   show(<PartClass>(<params>))
   ```

   Keep authored sources under `worlds/<slug>/cad/<id>.py` for easy re-editing. One file = one object.

4. **(Optional) Validate against the Prototype app** for anything non-trivial — screenshot its viewer and check
   the geometry:

   ```bash
   node .claude/scripts/cadbuildr/prototype-mcp.mjs run-python-file "worlds/<slug>/cad/<id>.py"
   node .claude/scripts/cadbuildr/prototype-mcp.mjs screenshot "/tmp/<id>.png" --view iso --wait-for-paint
   ```

5. **Register each object.** This runs `show_dag` locally (in the lib's venv) to confirm a valid DAG — no token,
   no broker — then writes the `.py` + `object.json` (`render: "cad"`):

   ```bash
   node .claude/scripts/cadbuildr/cad-object.mjs --world <slug> --object-id <id> \
     --python "worlds/<slug>/cad/<id>.py" --name "<Display Name>"
   ```

6. **World + placement.** Generate the world with `Agent(image-blast-world)` (non-blocking), then write
   `worlds/<slug>/scene.json` placements. Instances resolve by `objectId` = the object directory name; use
   `physics` for intent (`static` rests, `ghost` hovers, `rigidbody` falls). Scatter multiple instances of one
   object for "a bunch of them".

7. **Open the viewer:** `node .claude/scripts/project/show-url.mjs <slug>`. The app boots Pyodide once,
   micropip-installs the acquired libs (from the manifest), runs each object's Python, and renders the meshes
   live in the world.

## Rendering requirement

Live meshing happens in the browser via kernel-api and needs an endpoint at runtime, set in `.env`:
`VITE_KERNEL_API_BASE_URL` (a local kernel-api, or the hosted one + `VITE_CADBUILDR_SESSION_TOKEN`). Building and
validating CAD objects needs neither. If objects don't appear in the viewer, check those vars.

## Notes

- **Project-agnostic.** Never hardcode a library, package, or part name — derive everything from the lib the
  conversation gives you and from reading its source.
- A provided library must target a current Foundation (the kernel renders DAGs from Foundation ≈0.2+). If a lib
  pins a very old Foundation, its parts may not build a renderable DAG — surface that to the user.
- The Prototype app is only a **validation** surface (screenshots). It does not author CAD for you, and never
  delegate authoring to its `subagent` tool. No broker / hub-viewer.
- Generated demo worlds live under `worlds/` and are gitignored — not committed to the repo.
