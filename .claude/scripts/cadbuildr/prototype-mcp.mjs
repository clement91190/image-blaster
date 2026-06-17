#!/usr/bin/env node
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Thin MCP client for the CADBuildr Prototype desktop app. image-blaster uses it
// ONLY to validate geometry while building (open a workspace, run a Foundation
// Python file, screenshot the viewer, analyze). It does NOT build CAD for you —
// Claude authors the Foundation Python; the Prototype app is the visual check.

const DEFAULT_TIMEOUT_MS = 30_000

function usage() {
  console.log(`CADBuildr Prototype MCP bridge for image-blaster (geometry validation)

Usage:
  node .claude/scripts/cadbuildr/prototype-mcp.mjs status
  node .claude/scripts/cadbuildr/prototype-mcp.mjs tools
  node .claude/scripts/cadbuildr/prototype-mcp.mjs call <tool> [json-args]
  node .claude/scripts/cadbuildr/prototype-mcp.mjs wait-ready [--timeout-s N]
  node .claude/scripts/cadbuildr/prototype-mcp.mjs open-workspace <path>
  node .claude/scripts/cadbuildr/prototype-mcp.mjs run-python-file <path>
  node .claude/scripts/cadbuildr/prototype-mcp.mjs screenshot <out.png> [--view iso] [--wait-for-paint]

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
      clientInfo: { name: 'image-blaster-cadbuildr-bridge', version: '0.2.0' },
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

async function main() {
  const [command, ...argv] = process.argv.slice(2)
  if (!command || command === '-h' || command === '--help') {
    usage()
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

  throw new Error(`Unknown command: ${command}`)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
