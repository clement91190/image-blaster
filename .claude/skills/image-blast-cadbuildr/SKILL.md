---
name: image-blast-cadbuildr
description: Drive CADBuildr Prototype desktop app via its MCP server and combine CADBuildr geometry with an image-blaster world.
argument-hint: [world-slug] [workspace path or CAD prompt]
allowed-tools: Read Write Bash(node .claude/scripts/cadbuildr/prototype-mcp.mjs *) Bash(node .claude/scripts/project/project-state.mjs *) Bash(ls *)
---

# image-blast-cadbuildr

Use this when the user wants image-blaster to work with CADBuildr Prototype, CADBuildr's MCP server, or CADBuildr-generated geometry.

## Instructions

1. Ensure CADBuildr Prototype desktop app is running and signed in with real model access. Do not use local auth bypass for agent/model behavior checks.
2. Discover the Prototype MCP endpoint using the bridge:

```bash
node .claude/scripts/cadbuildr/prototype-mcp.mjs status
```

If discovery fails, ask the user to start the desktop app or set `CADBUILDR_PROTOTYPE_MCP_URL=http://127.0.0.1:<port>/mcp` from the app Settings page.

3. Inspect the image-blaster world state before sending CAD work:

```bash
node .claude/scripts/project/project-state.mjs --world "<world-slug>"
```

4. Create or reuse a CAD workspace, then open it in Prototype:

```bash
node .claude/scripts/cadbuildr/prototype-mcp.mjs open-workspace "<absolute-workspace-path>"
```

5. Put the requested CAD task in a prompt file inside the workspace. For the chess/table/chair forest demo, the one-shot helper creates the workspace and prompt:

```bash
node .claude/scripts/cadbuildr/prototype-mcp.mjs chess-demo --workspace "$(pwd)/cadbuildr-chess-world-workspace" --world "<world-slug>" --dry-run
```

6. Send the prompt through Prototype's MCP `subagent` tool so the visible desktop app does the CADBuildr work:

```bash
node .claude/scripts/cadbuildr/prototype-mcp.mjs subagent "<workspace>/PROMPT.md" --timeout-s 1800
```

7. Verify output with Prototype MCP tools rather than assuming success:

```bash
node .claude/scripts/cadbuildr/prototype-mcp.mjs wait-ready --timeout-s 120
node .claude/scripts/cadbuildr/prototype-mcp.mjs run-python-file "<workspace>/cadbuildr_chess_scene.py"
node .claude/scripts/cadbuildr/prototype-mcp.mjs screenshot "<workspace>/site/prototype-viewer.png" --view iso --wait-for-paint
```

8. The desired publishable output should be a static site under the CAD workspace (`site/index.html` + `site/assets/*`) that can be copied to or hosted from the CADBuildr chess repo on GitHub Pages. It should load local image-blaster world assets from `worlds/<world-slug>/output/world/` and place CADBuildr-generated chess/table/chair assets into that scene.

## Bridge commands

- `status`: MCP discovery + `get_workspace_status`.
- `tools`: list Prototype MCP tools.
- `wait-ready --timeout-s N`: poll until the renderer/workspace session is mounted.
- `open-workspace <path>`: open an absolute folder in Prototype.
- `run-python-file <path>`: run CADBuildr Python through Prototype.
- `screenshot <out.png> [--view iso] [--wait-for-paint]`: save the viewer screenshot as a PNG.
- `subagent <prompt-file-or-text> --timeout-s N`: prompt Prototype's visible CAD-building agent.
- `chess-demo --workspace <path> --world <slug>`: scaffold and run the table/chair/chess forest workflow.

## Known blocker / diagnosis

If `status` and `tools` work but `open-workspace`, `wait-ready`, or `screenshot` return `renderer_timeout`, the MCP daemon is alive but the desktop renderer is not ready. In practice this means the app window is not on a visible display, the user is still behind the AuthGate, or no foreground workspace/pi session is mounted. Do not bypass auth for model/agent behavior checks; ask the user to sign into Prototype on a visible session, then rerun `wait-ready`.

## Notes

- The bridge is a thin MCP client. It does not replace CADBuildr Prototype; the desktop app must be running because it owns the CAD runtime, viewer, and MCP server.
- `cadbuildr-chess-world-workspace/` is intentionally tracked as a reusable demo scaffold, but generated world files and exported GLBs under `site/assets/` stay ignored.
- Prefer local world assets over provider URLs. image-blaster's viewer and GitHub Pages output should load disk-copied assets.
