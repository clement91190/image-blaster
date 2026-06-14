#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const DEFAULT_TIMEOUT_MS = 30_000

function usage() {
  console.log(`CADbuildr Prototype MCP bridge for image-blaster

Usage:
  node .claude/scripts/cadbuildr/prototype-mcp.mjs status
  node .claude/scripts/cadbuildr/prototype-mcp.mjs tools
  node .claude/scripts/cadbuildr/prototype-mcp.mjs call <tool> [json-args]
  node .claude/scripts/cadbuildr/prototype-mcp.mjs wait-ready [--timeout-s N]
  node .claude/scripts/cadbuildr/prototype-mcp.mjs open-workspace <path>
  node .claude/scripts/cadbuildr/prototype-mcp.mjs run-python-file <path>
  node .claude/scripts/cadbuildr/prototype-mcp.mjs screenshot <out.png> [--view iso] [--wait-for-paint]
  node .claude/scripts/cadbuildr/prototype-mcp.mjs subagent <prompt-file-or-text> [--timeout-s N]
  node .claude/scripts/cadbuildr/prototype-mcp.mjs chess-demo [--workspace <path>] [--world <slug>] [--generate-world] [--regenerate-world] [--dry-run]

Discovery:
  CADBUILDR_PROTOTYPE_MCP_URL=http://127.0.0.1:<port>/mcp
  CADBUILDR_PROTOTYPE_MCP_DISCOVERY=/path/to/prototype-mcp.json

The desktop app writes prototype-mcp.json while it is running. On macOS this is
usually ~/Library/Application Support/com.cadbuildr.prototype/prototype-mcp.json;
on Linux it is usually ~/.local/share/com.cadbuildr.prototype/prototype-mcp.json.`)
}

function repoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
}

function candidateDiscoveryPaths() {
  const home = os.homedir()
  return [
    process.env.CADBUILDR_PROTOTYPE_MCP_DISCOVERY,
    path.join(home, 'Library/Application Support/com.cadbuildr.prototype/prototype-mcp.json'),
    path.join(home, '.local/share/com.cadbuildr.prototype/prototype-mcp.json'),
    path.join(home, '.config/com.cadbuildr.prototype/prototype-mcp.json'),
    path.join(home, '.local/share/CADbuildr Prototype/prototype-mcp.json'),
  ].filter(Boolean)
}

function readDiscovery() {
  if (process.env.CADBUILDR_PROTOTYPE_MCP_URL) {
    return { url: process.env.CADBUILDR_PROTOTYPE_MCP_URL, source: 'CADBUILDR_PROTOTYPE_MCP_URL' }
  }

  for (const candidate of candidateDiscoveryPaths()) {
    try {
      if (!fs.existsSync(candidate)) continue
      const data = JSON.parse(fs.readFileSync(candidate, 'utf8'))
      const url = data.url ?? data.mcp_url ?? data.base_url
      if (typeof url === 'string' && url.startsWith('http')) {
        return { ...data, url, source: candidate }
      }
    } catch (error) {
      throw new Error(`Failed to read CADBuildr Prototype MCP discovery file ${candidate}: ${error.message}`)
    }
  }

  throw new Error(
    'CADBuildr Prototype MCP endpoint not found. Start the CADBuildr Prototype desktop app, open Settings, or set CADBUILDR_PROTOTYPE_MCP_URL.',
  )
}

function parseSse(text) {
  const blocks = text.split(/\n\n+/)
  for (const block of blocks) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trimStart())
    if (!dataLines.length) continue
    const data = dataLines.join('\n')
    if (data === '[DONE]') continue
    try {
      return JSON.parse(data)
    } catch {
      // Keep looking. Some transports send comments/heartbeats before JSON.
    }
  }
  throw new Error(`MCP server returned SSE without a JSON data event: ${text.slice(0, 500)}`)
}

async function readMcpResponse(response) {
  const contentType = response.headers.get('content-type') ?? ''
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from MCP server: ${text.slice(0, 1000)}`)
  }
  if (!text.trim()) return null
  if (contentType.includes('text/event-stream')) return parseSse(text)
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`MCP server returned non-JSON response (${contentType}): ${text.slice(0, 500)} (${error.message})`)
  }
}

class StreamableHttpMcpClient {
  constructor(url) {
    this.url = url
    this.nextId = 1
    this.sessionId = undefined
  }

  async post(payload, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const headers = {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      }
      if (this.sessionId) headers['mcp-session-id'] = this.sessionId
      const response = await fetch(this.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      const sessionId = response.headers.get('mcp-session-id')
      if (sessionId) this.sessionId = sessionId
      return await readMcpResponse(response)
    } finally {
      clearTimeout(timer)
    }
  }

  async request(method, params, timeoutMs) {
    const id = this.nextId++
    const response = await this.post({ jsonrpc: '2.0', id, method, params }, timeoutMs)
    if (response?.error) {
      throw new Error(`${method} failed: ${JSON.stringify(response.error)}`)
    }
    return response?.result
  }

  async notify(method, params) {
    await this.post({ jsonrpc: '2.0', method, params })
  }

  async initialize() {
    await this.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'image-blaster-cadbuildr-bridge', version: '0.1.0' },
    })
    await this.notify('notifications/initialized', {})
  }

  async listTools() {
    return this.request('tools/list', {})
  }

  async callTool(name, args = {}, timeoutMs) {
    return this.request('tools/call', { name, arguments: args }, timeoutMs)
  }
}

function parseJsonArg(value) {
  if (!value) return {}
  try {
    return JSON.parse(value)
  } catch (error) {
    throw new Error(`Expected JSON args, got: ${value}\n${error.message}`)
  }
}

function explainToolError(result) {
  const text = textFromToolResult({ ...result, isError: false })
  if (text.includes('renderer_timeout')) {
    return `${text}\n\nCADBuildr Prototype MCP is reachable, but the desktop renderer did not answer. Make sure the app window is open on a visible display, signed in with real model access, and past the AuthGate so a workspace/viewer is mounted.`
  }
  if (text.includes('no_workspace')) {
    return `${text}\n\nOpen a workspace first with: node .claude/scripts/cadbuildr/prototype-mcp.mjs open-workspace <absolute-folder>`
  }
  return text
}

function assertToolOk(result, toolName) {
  if (result?.isError) {
    throw new Error(`${toolName} returned an MCP error:\n${explainToolError(result)}`)
  }
  return result
}

function textFromToolResult(result) {
  const content = result?.content
  if (!Array.isArray(content)) return JSON.stringify(result, null, 2)
  return content.map((part) => {
    if (part.type === 'text') return part.text
    if (part.type === 'image') return `[image ${part.mimeType ?? ''} ${part.data?.length ?? 0} base64 chars]`
    return JSON.stringify(part)
  }).join('\n')
}

function promptTextFromFileOrLiteral(value) {
  const resolved = path.resolve(value)
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return fs.readFileSync(resolved, 'utf8')
  }
  return value
}

function parseFirstJsonText(result) {
  const text = textFromToolResult(result)
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function imagePartFromToolResult(result) {
  const content = result?.content
  if (!Array.isArray(content)) return null
  return content.find((part) => part.type === 'image' && typeof part.data === 'string') ?? null
}

async function waitReady(client, timeoutS = 120) {
  const deadline = Date.now() + timeoutS * 1000
  let lastStatus = null
  let lastScreenshotError = null
  while (Date.now() < deadline) {
    try {
      const status = assertToolOk(await client.callTool('get_workspace_status', {}, 15_000), 'get_workspace_status')
      lastStatus = parseFirstJsonText(status) ?? status
      const workspace = lastStatus?.workspace
      const sessionId = lastStatus?.session_id
      if (workspace && sessionId) return { ok: true, workspace, session_id: sessionId, status: lastStatus }
    } catch (error) {
      lastStatus = { error: error.message }
    }

    try {
      const screenshot = await client.callTool('screenshot', { target: 'viewer', wait_for_paint: false }, 20_000)
      if (!screenshot?.isError) return { ok: true, status: lastStatus, screenshot: textFromToolResult(screenshot) }
      lastScreenshotError = explainToolError(screenshot)
    } catch (error) {
      lastScreenshotError = error.message
    }
    await new Promise((resolve) => setTimeout(resolve, 2500))
  }
  throw new Error(`CADBuildr Prototype renderer did not become ready within ${timeoutS}s. Last status: ${JSON.stringify(lastStatus)}. Last screenshot: ${lastScreenshotError ?? 'none'}`)
}

async function saveScreenshot(client, outPath, options = {}) {
  const result = assertToolOk(await client.callTool('screenshot', {
    target: 'viewer',
    view: options.view ?? null,
    wait_for_paint: Boolean(options.waitForPaint),
  }, options.waitForPaint ? 90_000 : 30_000), 'screenshot')
  const image = imagePartFromToolResult(result)
  if (!image) throw new Error(`screenshot returned no image payload: ${textFromToolResult(result)}`)
  const resolved = path.resolve(outPath)
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  fs.writeFileSync(resolved, Buffer.from(image.data, 'base64'))
  return { path: resolved, mimeType: image.mimeType ?? 'image/png', bytes: fs.statSync(resolved).size }
}

function optionValue(argv, flag, fallback) {
  const index = argv.indexOf(flag)
  if (index === -1) return fallback
  return argv[index + 1] ?? fallback
}

function writeFileIfMissing(filePath, content) {
  if (fs.existsSync(filePath)) return false
  fs.writeFileSync(filePath, content)
  return true
}

function latestWorldGlb(worldSlug) {
  const worldDir = path.join(repoRoot(), 'worlds', worldSlug, 'output', 'world')
  if (!fs.existsSync(worldDir)) return null
  const candidates = fs.readdirSync(worldDir)
    .map((name) => {
      const match = /^(\d+)-world\.glb$/i.exec(name)
      return match ? { index: Number(match[1]), path: path.join(worldDir, name) } : null
    })
    .filter(Boolean)
    .sort((a, b) => b.index - a.index)
  return candidates[0]?.path ?? null
}

function runWorldLabsGeneration(worldSlug, { regenerate = false, requireKey = false } = {}) {
  if (!process.env.WORLD_LABS_API_KEY) {
    if (requireKey) throw new Error('WORLD_LABS_API_KEY is required for --generate-world/--regenerate-world.')
    return { generated: false, reason: 'WORLD_LABS_API_KEY is not set' }
  }

  const prompt = [
    'A magical mossy forest clearing designed as a photoreal World Labs Marble environment.',
    'An empty cinematic woodland tabletop scene with soft shafts of light, ancient trees, ferns, stones, and enough open flat ground for a wooden chess table and chair.',
    'No people, no chess pieces, no furniture in the generated world; leave the center clear for CADBuildr geometry to be added on top.',
  ].join(' ')

  const args = [
    '.claude/scripts/world/generate-world.mjs',
    '--world', worldSlug,
    '--prompt', prompt,
    '--poll-interval-ms', '10000',
  ]
  if (regenerate) args.push('--regenerate')

  const result = spawnSync(process.execPath, args, {
    cwd: repoRoot(),
    stdio: 'inherit',
    env: process.env,
  })
  if (result.status !== 0) {
    throw new Error(`World Labs generation failed for ${worldSlug} (exit ${result.status ?? 'signal ' + result.signal}).`)
  }
  return { generated: true }
}

function syncWorldAssetIntoSite(workspacePath, worldSlug) {
  const source = latestWorldGlb(worldSlug)
  const destDir = path.join(workspacePath, 'site', 'assets', 'world')
  fs.mkdirSync(destDir, { recursive: true })
  if (!source) {
    const fallback = path.join(destDir, 'forest-world.glb')
    return {
      copied: false,
      source: null,
      destination: fs.existsSync(fallback) ? fallback : null,
      reason: `No image-blaster World Labs GLB found under worlds/${worldSlug}/output/world`,
    }
  }

  const dest = path.join(destDir, 'forest-world.glb')
  fs.copyFileSync(source, dest)
  fs.writeFileSync(path.join(destDir, 'WORLD_ASSET_SOURCE.md'), `# Forest world asset\n\nCopied from image-blaster World Labs output.\n\n- World slug: ${worldSlug}\n- Source: ${path.relative(repoRoot(), source)}\n- Site asset: ${path.relative(repoRoot(), dest)}\n`)
  return { copied: true, source, destination: dest }
}

async function createChessWorkspace(workspacePath, worldSlug) {
  fs.mkdirSync(workspacePath, { recursive: true })
  const prompt = `Use CADBuildr's chess-piece examples/library to create a small product-shot scene for GitHub Pages.

Goal:
- Create a wooden table and a chair in CADBuildr.
- Place a CADBuildr chess set on top of the table. Use the CADBuildr chess library/examples for the pieces (king, queen, rook, bishop, knight, pawn) rather than hand-waving simple cylinders.
- Export the table, chair, board, and chess pieces as web-friendly assets (prefer GLB where the Prototype supports it).
- Use the image-blaster world "${worldSlug}" as the surrounding world, ideally a cool forest-like World Labs environment.
- Produce a static web page that can be hosted on GitHub Pages. It should load the image-blaster world and put the CADBuildr chess scene on the table.

Asset contract for ./site:
- World assets: ./site/assets/world/ (copy from ../worlds/${worldSlug}/output/world when available)
- Table: ./site/assets/chess/table.glb
- Chair: ./site/assets/chess/chair.glb
- Board: ./site/assets/chess/board.glb
- Pieces: ./site/assets/chess/pieces/{white,black}-{king,queen,rook,bishop,knight,pawn}.glb
- If GLB export is not available yet, leave the placeholder boxes in ./site/index.html working and document the missing exports in ./site/README.md.

Implementation notes:
- Keep generated CAD source in this workspace.
- Start from cadbuildr_chess_scene.py; it already scaffolds table/chair/board/piece placement and points to the monorepo chess library.
- Prefer a simple static site under ./site with index.html and local assets.
- If the image-blaster world assets are in ../worlds/${worldSlug}, copy or reference only web-hostable local files.
- Make the result self-contained enough to publish to GitHub Pages from the chess CADBuildr repo.
- After each CAD run, use the Prototype MCP screenshot tool to verify the viewer rather than assuming it worked.
`

  const readme = `# CADBuildr + image-blaster chess-world workspace

This workspace is generated by image-blaster's CADBuildr Prototype MCP bridge.

## Intended flow

1. Generate or place a forest-like World Labs/image-blaster world under:

   \`../worlds/${worldSlug}/output/world/\`

2. Start CADBuildr Prototype desktop app on a visible display and sign in with real model access.
3. Run from image-blaster:

   \`\`\`sh
   node .claude/scripts/cadbuildr/prototype-mcp.mjs chess-demo --workspace ${workspacePath} --world ${worldSlug}
   \`\`\`

4. The bridge opens this folder in Prototype and prompts its MCP \`subagent\` tool with \`PROMPT.md\`.
5. The agent should create CADBuildr files, export web assets, and update the GitHub-Pages-ready static site in \`site/\`.

## Local preview

\`\`\`sh
python3 -m http.server 4173 --directory site
# open http://127.0.0.1:4173
\`\`\`

## Prompt

See [PROMPT.md](PROMPT.md).
`

  const starter = `from cadbuildr.foundation import *

"""CADBuildr chess/table/chair scene scaffold for Prototype MCP.

This file is intentionally concrete enough to run as a first render, while still
leaving the Prototype subagent room to replace the placeholder chess pieces with
CADBuildr's real chess library.

Known chess source in the CADBuildr monorepo:
  /home/clement/src/monorepo/tsjs/packages/others/data/src/foundation_ex/parts/chess_parts/

The examples define Pawn/Rook/King/etc. as Part subclasses. A Prototype agent
with access to that repo should import/copy those classes, scale them down, and
place them on the board coordinates below before exporting GLBs into site/assets.
"""

SQUARE = 14
BOARD_THICKNESS = 4
TABLE_TOP_W = 150
TABLE_TOP_D = 120
TABLE_TOP_THICKNESS = 8
TABLE_HEIGHT = 72


class BoxPart(Part):
    def __init__(self, name, size, loc, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Box(s.origin, w=size[0], h=size[1], d=size[2]))
        self.translate(loc)
        self.paint(color)
        self.name = name


class CylinderPart(Part):
    def __init__(self, name, radius, height, loc, color):
        super().__init__()
        s = Sketch(self.xy())
        self.add_operation(Cylinder(s.origin, radius=radius, height=height))
        self.translate(loc)
        self.paint(color)
        self.name = name


class ChessTableScene(Assembly):
    def __init__(self):
        # Table top and legs.
        self.add_component(BoxPart("table_top", [TABLE_TOP_W, TABLE_TOP_D, TABLE_TOP_THICKNESS], [0, 0, TABLE_HEIGHT], "brown"))
        for x in (-TABLE_TOP_W / 2 + 12, TABLE_TOP_W / 2 - 12):
            for y in (-TABLE_TOP_D / 2 + 12, TABLE_TOP_D / 2 - 12):
                self.add_component(CylinderPart("table_leg", 4, TABLE_HEIGHT, [x, y, TABLE_HEIGHT / 2], "dark_brown"))

        # Chair beside the table.
        self.add_component(BoxPart("chair_seat", [42, 38, 6], [0, -105, 42], "reddish_brown"))
        self.add_component(BoxPart("chair_back", [42, 6, 48], [0, -124, 66], "reddish_brown"))
        for x in (-16, 16):
            for y in (-118, -92):
                self.add_component(CylinderPart("chair_leg", 2.5, 42, [x, y, 21], "dark_brown"))

        # Chess board on table.
        board_z = TABLE_HEIGHT + TABLE_TOP_THICKNESS / 2 + BOARD_THICKNESS / 2 + 1
        board_size = SQUARE * 8
        self.add_component(BoxPart("board_base", [board_size + 4, board_size + 4, BOARD_THICKNESS], [0, 0, board_z], "tan"))
        for file in range(8):
            for rank in range(8):
                color = "white" if (file + rank) % 2 == 0 else "black"
                x = (file - 3.5) * SQUARE
                y = (rank - 3.5) * SQUARE
                self.add_component(BoxPart(f"square_{file}_{rank}", [SQUARE, SQUARE, 1.2], [x, y, board_z + 2.7], color))

        # Placeholder pieces. The Prototype subagent should replace these with
        # the real CADBuildr chess Part classes and export each unique piece.
        piece_z = board_z + 7
        back_rank = ["rook", "knight", "bishop", "queen", "king", "bishop", "knight", "rook"]
        for side, rank_y, pawn_y, color in (("white", -3.5, -2.5, "light_blue"), ("black", 3.5, 2.5, "dark_bluish_gray")):
            for file, piece in enumerate(back_rank):
                x = (file - 3.5) * SQUARE
                self.add_component(CylinderPart(f"{side}_{piece}_{file}", 3.2, 10 if piece != "king" else 14, [x, rank_y * SQUARE, piece_z], color))
            for file in range(8):
                x = (file - 3.5) * SQUARE
                self.add_component(CylinderPart(f"{side}_pawn_{file}", 2.6, 8, [x, pawn_y * SQUARE, piece_z], color))


show(ChessTableScene())
`

  const siteReadme = `# GitHub Pages chess world output

This directory is the static output target for the CADBuildr chess + image-blaster world demo.

## Preview locally

\`\`\`sh
python3 -m http.server 4173 --directory site
\`\`\`

Then open http://127.0.0.1:4173.

## Asset layout

- \`assets/world/\`: World Labs/image-blaster world files copied from \`../../worlds/${worldSlug}/output/world/\`.
- \`assets/chess/table.glb\`, \`chair.glb\`, \`board.glb\`: CADBuildr exports.
- \`assets/chess/pieces/*.glb\`: CADBuildr chess piece exports.

The checked-in page has procedural placeholders, so it is viewable before Prototype exports GLBs. When GLBs are present, \`viewer.js\` loads them automatically.
`

  fs.writeFileSync(path.join(workspacePath, 'PROMPT.md'), prompt)
  fs.writeFileSync(path.join(workspacePath, 'README.md'), readme)
  fs.writeFileSync(path.join(workspacePath, 'cadbuildr_chess_scene.py'), starter)
  fs.mkdirSync(path.join(workspacePath, 'site', 'assets', 'world'), { recursive: true })
  fs.mkdirSync(path.join(workspacePath, 'site', 'assets', 'chess', 'pieces'), { recursive: true })
  writeFileIfMissing(path.join(workspacePath, 'site', 'README.md'), siteReadme)
  writeFileIfMissing(path.join(workspacePath, 'site', 'index.html'), siteHtml(worldSlug))
  writeFileIfMissing(path.join(workspacePath, 'site', 'viewer.js'), siteViewerJs(worldSlug))
  return { workspacePath, promptPath: path.join(workspacePath, 'PROMPT.md') }
}

function siteHtml(worldSlug) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>CADBuildr chess in ${worldSlug}</title>
  <style>
    html, body, #app { margin: 0; width: 100%; height: 100%; overflow: hidden; background: #08120c; color: #f4f1df; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }
    .hud { position: fixed; left: 18px; top: 18px; max-width: 430px; padding: 14px 16px; border: 1px solid rgba(255,255,255,.18); border-radius: 16px; background: rgba(5, 12, 8, .68); backdrop-filter: blur(10px); box-shadow: 0 18px 60px rgba(0,0,0,.35); }
    .hud h1 { margin: 0 0 6px; font-size: 18px; letter-spacing: .02em; }
    .hud p { margin: 0; color: #cdd8c7; line-height: 1.35; font-size: 13px; }
    .badge { display: inline-block; margin-top: 10px; padding: 4px 8px; border-radius: 999px; background: rgba(127, 209, 126, .16); color: #b6f2b2; font-size: 12px; }
  </style>
</head>
<body>
  <div id="app"></div>
  <aside class="hud">
    <h1>CADBuildr chess world</h1>
    <p>A CADBuildr chess set staged on a table inside an image-blaster / World Labs forest world.</p>
    <span class="badge" id="asset-status">loading assets…</span>
  </aside>
  <script type="module" src="./viewer.js"></script>
</body>
</html>
`
}

function siteViewerJs(worldSlug) {
  return `import * as THREE from 'https://esm.sh/three@0.180.0'
import { OrbitControls } from 'https://esm.sh/three@0.180.0/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'https://esm.sh/three@0.180.0/examples/jsm/loaders/GLTFLoader.js'

const root = document.getElementById('app')
const status = document.getElementById('asset-status')
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x08120c)
scene.fog = new THREE.FogExp2(0x0d1d11, 0.018)

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000)
camera.position.set(105, 86, 140)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
root.appendChild(renderer.domElement)

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 30, 0)
controls.enableDamping = true

scene.add(new THREE.HemisphereLight(0xddeecf, 0x21351f, 1.4))
const sun = new THREE.DirectionalLight(0xfff2c7, 2.8)
sun.position.set(90, 140, 70)
sun.castShadow = true
sun.shadow.mapSize.set(2048, 2048)
scene.add(sun)

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(230, 96),
  new THREE.MeshStandardMaterial({ color: 0x19351f, roughness: 0.95 })
)
ground.rotation.x = -Math.PI / 2
ground.receiveShadow = true
scene.add(ground)

function mat(color, roughness = 0.8) {
  return new THREE.MeshStandardMaterial({ color, roughness })
}

function box(name, size, pos, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material)
  mesh.name = name
  mesh.position.set(...pos)
  mesh.castShadow = true
  mesh.receiveShadow = true
  scene.add(mesh)
  return mesh
}

function cyl(name, radius, height, pos, material) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 32), material)
  mesh.name = name
  mesh.position.set(...pos)
  mesh.castShadow = true
  mesh.receiveShadow = true
  scene.add(mesh)
  return mesh
}

function addProceduralForest() {
  const trunk = mat(0x5a351d)
  const leaves = mat(0x244f2c)
  for (let i = 0; i < 90; i++) {
    const angle = Math.random() * Math.PI * 2
    const radius = 80 + Math.random() * 135
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius
    const h = 16 + Math.random() * 20
    cyl('tree-trunk', 1.4, h, [x, h / 2, z], trunk)
    const crown = new THREE.Mesh(new THREE.ConeGeometry(7 + Math.random() * 5, 22 + Math.random() * 18, 8), leaves)
    crown.position.set(x, h + 10, z)
    crown.castShadow = true
    scene.add(crown)
  }
}

function addPlaceholderChessScene() {
  const wood = mat(0x7b4b28)
  const darkWood = mat(0x3f2415)
  const white = mat(0xf2eed8)
  const black = mat(0x22242a)
  const boardLight = mat(0xd8b46a)
  const boardDark = mat(0x53351f)

  box('table-top', [150, 8, 120], [0, 43, 0], wood)
  for (const x of [-62, 62]) for (const z of [-47, 47]) cyl('table-leg', 4, 84, [x, 0, z], darkWood)
  box('chair-seat', [42, 6, 38], [0, 25, -105], wood)
  box('chair-back', [42, 48, 6], [0, 52, -124], wood)
  for (const x of [-16, 16]) for (const z of [-118, -92]) cyl('chair-leg', 2.5, 50, [x, 0, z], darkWood)

  const square = 12
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    box('board-square', [square, 1.2, square], [(f - 3.5) * square, 50, (r - 3.5) * square], (f + r) % 2 ? boardDark : boardLight)
  }
  const back = ['rook','knight','bishop','queen','king','bishop','knight','rook']
  for (const [side, zBack, zPawn, material] of [['white', -42, -30, white], ['black', 42, 30, black]]) {
    for (let i = 0; i < 8; i++) {
      cyl(side + '-' + back[i], back[i] === 'king' ? 3.5 : 3, back[i] === 'king' ? 16 : 12, [(i - 3.5) * square, 58, zBack], material)
      cyl(side + '-pawn', 2.3, 9, [(i - 3.5) * square, 56, zPawn], material)
    }
  }
}

async function loadIfPresent(url, onLoad) {
  try {
    const response = await fetch(url, { method: 'HEAD' })
    if (!response.ok) return false
    await onLoad(url)
    return true
  } catch {
    return false
  }
}

async function loadCadGlbs() {
  const loader = new GLTFLoader()
  let loaded = 0
  for (const asset of ['table.glb', 'chair.glb', 'board.glb']) {
    const ok = await loadIfPresent('./assets/chess/' + asset, (url) => new Promise((resolve, reject) => {
      loader.load(url, (gltf) => { gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true } }); scene.add(gltf.scene); loaded++; resolve() }, undefined, reject)
    }))
    if (!ok) continue
  }
  return loaded
}

async function boot() {
  addProceduralForest()
  const glbs = await loadCadGlbs()
  if (!glbs) addPlaceholderChessScene()
  status.textContent = glbs ? 'CADBuildr GLBs loaded' : 'placeholder CAD scene; awaiting Prototype GLB exports'
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

boot()
renderer.setAnimationLoop(() => {
  controls.update()
  renderer.render(scene, camera)
})
`
}

async function main() {
  const [command, ...argv] = process.argv.slice(2)
  if (!command || command === '-h' || command === '--help') {
    usage()
    return
  }

  if (command === 'chess-demo' && argv.includes('--dry-run')) {
    const workspace = path.resolve(optionValue(argv, '--workspace', path.join(repoRoot(), 'cadbuildr-chess-world-workspace')))
    const world = optionValue(argv, '--world', 'forest-chess-world')
    const requestedWorldGeneration = argv.includes('--generate-world') || argv.includes('--regenerate-world')
    const shouldGenerateWorld = requestedWorldGeneration || (!latestWorldGlb(world) && process.env.WORLD_LABS_API_KEY)
    const worldGeneration = shouldGenerateWorld ? runWorldLabsGeneration(world, { regenerate: argv.includes('--regenerate-world'), requireKey: requestedWorldGeneration }) : { generated: false, reason: latestWorldGlb(world) ? 'existing image-blaster world asset found' : 'WORLD_LABS_API_KEY is not set' }
    const created = await createChessWorkspace(workspace, world)
    const worldAsset = syncWorldAssetIntoSite(workspace, world)
    console.log(JSON.stringify({ dryRun: true, ...created, worldGeneration, worldAsset }, null, 2))
    return
  }

  const discovery = readDiscovery()
  const client = new StreamableHttpMcpClient(discovery.url)
  await client.initialize()

  if (command === 'status') {
    const result = await client.callTool('get_workspace_status')
    console.log(JSON.stringify({ endpoint: discovery, result }, null, 2))
    return
  }

  if (command === 'tools') {
    console.log(JSON.stringify(await client.listTools(), null, 2))
    return
  }

  if (command === 'call') {
    const [toolName, jsonArgs] = argv
    if (!toolName) throw new Error('call requires a tool name')
    const result = await client.callTool(toolName, parseJsonArg(jsonArgs), Number(optionValue(argv, '--timeout-ms', DEFAULT_TIMEOUT_MS)))
    console.log(JSON.stringify(result, null, 2))
    return
  }

  if (command === 'wait-ready') {
    const timeoutS = Number(optionValue(argv, '--timeout-s', 120))
    console.log(JSON.stringify(await waitReady(client, timeoutS), null, 2))
    return
  }

  if (command === 'screenshot') {
    const outPath = argv[0]
    if (!outPath) throw new Error('screenshot requires an output PNG path')
    const saved = await saveScreenshot(client, outPath, {
      view: optionValue(argv, '--view', null),
      waitForPaint: argv.includes('--wait-for-paint'),
    })
    console.log(JSON.stringify(saved, null, 2))
    return
  }

  if (command === 'open-workspace') {
    const workspace = argv[0]
    if (!workspace) throw new Error('open-workspace requires a path')
    const result = assertToolOk(await client.callTool('open_workspace', { path: path.resolve(workspace) }, 70_000), 'open_workspace')
    console.log(textFromToolResult(result))
    return
  }

  if (command === 'run-python-file') {
    const file = argv[0]
    if (!file) throw new Error('run-python-file requires a Python path')
    const result = assertToolOk(await client.callTool('run_python_file', {
      file_path: path.resolve(file),
    }, 130_000), 'run_python_file')
    console.log(textFromToolResult(result))
    return
  }

  if (command === 'subagent') {
    const promptArg = argv[0]
    if (!promptArg) throw new Error('subagent requires a prompt file or prompt text')
    const timeoutS = Number(optionValue(argv, '--timeout-s', 1800))
    const result = assertToolOk(await client.callTool('subagent', {
      prompt: promptTextFromFileOrLiteral(promptArg),
      timeout_seconds: timeoutS,
    }, (timeoutS + 30) * 1000), 'subagent')
    console.log(textFromToolResult(result))
    return
  }

  if (command === 'chess-demo') {
    const workspace = path.resolve(optionValue(argv, '--workspace', path.join(repoRoot(), 'cadbuildr-chess-world-workspace')))
    const world = optionValue(argv, '--world', 'forest-chess-world')
    const requestedWorldGeneration = argv.includes('--generate-world') || argv.includes('--regenerate-world')
    const shouldGenerateWorld = requestedWorldGeneration || (!latestWorldGlb(world) && process.env.WORLD_LABS_API_KEY)
    const worldGeneration = shouldGenerateWorld ? runWorldLabsGeneration(world, { regenerate: argv.includes('--regenerate-world'), requireKey: requestedWorldGeneration }) : { generated: false, reason: latestWorldGlb(world) ? 'existing image-blaster world asset found' : 'WORLD_LABS_API_KEY is not set' }
    const created = await createChessWorkspace(workspace, world)
    const worldAsset = syncWorldAssetIntoSite(workspace, world)
    console.error(`Created workspace: ${created.workspacePath}`)
    console.error(`World asset: ${worldAsset.destination ?? worldAsset.reason}`)
    if (worldGeneration.generated) console.error('Generated image-blaster World Labs world before opening Prototype.')
    console.error('Opening workspace in CADBuildr Prototype...')
    console.log(textFromToolResult(assertToolOk(await client.callTool('open_workspace', { path: created.workspacePath }, 70_000), 'open_workspace')))
    console.error('Prompting CADBuildr Prototype subagent...')
    const result = assertToolOk(await client.callTool('subagent', {
      prompt: fs.readFileSync(created.promptPath, 'utf8'),
      timeout_seconds: 1800,
    }, 1830_000), 'subagent')
    console.log(textFromToolResult(result))
    return
  }

  throw new Error(`Unknown command: ${command}`)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
