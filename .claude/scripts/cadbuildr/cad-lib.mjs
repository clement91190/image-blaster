#!/usr/bin/env node
// Acquire a CADBuildr Foundation library so its parts can be used as CAD objects.
//
// Project-agnostic: the library is whatever the conversation provides — a git
// URL, a local path, or a PyPI spec. Nothing about any specific library is
// baked in here.
//
// It makes the library usable in BOTH places a CAD object runs:
//   - locally, in a repo-local venv, for the `show_dag` validation gate
//   - in the browser, where Pyodide micropip-installs the same lib at runtime
//
// The library's own metadata resolves the Foundation version (we don't guess);
// that resolved version is recorded in the manifest so the browser boots the
// matching Foundation.
//
// Usage:
//   node .claude/scripts/cadbuildr/cad-lib.mjs --source <git-url|local-path|pypi-spec> \
//     [--name <package>] [--ref <branch-or-tag>] [--import <python.import.path>] [--force]

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");
const LIB_CACHE = path.join(REPO_ROOT, ".cadbuildr-libs");
const PUBLIC_LIBS = path.join(REPO_ROOT, "app", "public", "cad-libs");
const MANIFEST = path.join(PUBLIC_LIBS, "manifest.json");
const VENV_DIR = path.join(LIB_CACHE, ".venv");
const VENV_PYTHON = path.join(VENV_DIR, "bin", "python");

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i += 1;
    }
  }
  return flags;
}

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { encoding: "utf8", ...opts });
  if (result.error) throw new Error(`${cmd} failed to start: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(" ")} exited ${result.status}\n${(result.stderr || result.stdout || "").trim()}`);
  }
  return (result.stdout || "").trim();
}

function ensureVenv() {
  if (!fs.existsSync(VENV_PYTHON)) {
    fs.mkdirSync(LIB_CACHE, { recursive: true });
    run("uv", ["venv", VENV_DIR]);
  }
  return VENV_PYTHON;
}

function uvPip(args) {
  run("uv", ["pip", ...args, "--python", VENV_PYTHON]);
}

function installedVersion(pkg) {
  try {
    return run(VENV_PYTHON, ["-c", `import importlib.metadata as m; print(m.version(${JSON.stringify(pkg)}))`]);
  } catch {
    return undefined;
  }
}

function isGitSource(source) {
  return /^(https?:\/\/|git@|ssh:\/\/).+/.test(source) || source.endsWith(".git");
}

function slugFromGit(source) {
  const base = source.replace(/\.git$/, "").replace(/\/+$/, "").split("/").pop() || "lib";
  return base.toLowerCase().replace(/[^a-z0-9_-]/g, "-");
}

function readPyprojectName(dir) {
  const file = path.join(dir, "pyproject.toml");
  if (!fs.existsSync(file)) return undefined;
  const match = fs.readFileSync(file, "utf8").match(/^\s*name\s*=\s*["']([^"']+)["']/m);
  return match ? match[1] : undefined;
}

function newestWheel(dir) {
  if (!fs.existsSync(dir)) return undefined;
  const wheels = fs.readdirSync(dir).filter((f) => f.endsWith(".whl"));
  if (!wheels.length) return undefined;
  return wheels
    .map((name) => ({ name, mtime: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime)[0].name;
}

function readManifest() {
  if (!fs.existsSync(MANIFEST)) return { libs: [] };
  try {
    const data = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
    if (Array.isArray(data)) return { libs: data }; // migrate old format
    return { foundation: data.foundation, libs: Array.isArray(data.libs) ? data.libs : [] };
  } catch {
    return { libs: [] };
  }
}

function writeManifest(manifest) {
  fs.mkdirSync(PUBLIC_LIBS, { recursive: true });
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
}

function upsertLib(entry, foundationVersion) {
  const manifest = readManifest();
  manifest.libs = manifest.libs.filter((e) => e.package !== entry.package);
  manifest.libs.push(entry);
  if (foundationVersion) manifest.foundation = foundationVersion;
  writeManifest(manifest);
  return manifest;
}

function main() {
  const flags = parseArgs(process.argv.slice(2));
  const source = flags.source;
  if (!source) throw new Error("--source <git-url|local-path|pypi-spec> is required.");

  ensureVenv();

  const looksLikePath = fs.existsSync(path.resolve(source));
  const importHint = typeof flags.import === "string" ? flags.import : undefined;

  // PyPI spec: install by name (with deps so the right Foundation is pulled);
  // the browser micropip-installs the same name at runtime.
  if (!isGitSource(source) && !looksLikePath) {
    const pkg = flags.name || source.split(/[<>=!~ ]/)[0];
    uvPip(["install", source, "--reinstall"]);
    const foundation = installedVersion("cadbuildr-foundation");
    const manifest = upsertLib({ package: pkg, pypi: source, ...(importHint ? { import: importHint } : {}) }, foundation);
    console.log(JSON.stringify({ ok: true, package: pkg, source: "pypi", spec: source, foundation, libs: manifest.libs.length }, null, 2));
    return;
  }

  // Resolve a local source directory (clone git if needed).
  let sourceDir;
  if (isGitSource(source)) {
    fs.mkdirSync(LIB_CACHE, { recursive: true });
    const name = flags.name || slugFromGit(source);
    sourceDir = path.join(LIB_CACHE, name);
    if (flags.force && fs.existsSync(sourceDir)) fs.rmSync(sourceDir, { recursive: true, force: true });
    if (!fs.existsSync(sourceDir)) {
      const cloneArgs = ["clone", "--depth", "1"];
      if (flags.ref) cloneArgs.push("--branch", String(flags.ref));
      cloneArgs.push(source, sourceDir);
      run("git", cloneArgs);
    }
  } else {
    sourceDir = path.resolve(source);
  }

  const pkg = flags.name || readPyprojectName(sourceDir) || path.basename(sourceDir);

  // Build a wheel (PEP 517 — poetry/setuptools/hatch all work).
  const distDir = path.join(sourceDir, "dist");
  run("uv", ["build", "--wheel", "--out-dir", distDir, sourceDir]);
  const wheel = newestWheel(distDir);
  if (!wheel) throw new Error(`No wheel produced for ${sourceDir}`);

  // Install with deps so the library's pinned Foundation version is resolved.
  uvPip(["install", path.join(distDir, wheel), "--reinstall"]);
  const foundation = installedVersion("cadbuildr-foundation");

  // Host the wheel for the browser runtime + record it in the manifest.
  fs.mkdirSync(PUBLIC_LIBS, { recursive: true });
  fs.copyFileSync(path.join(distDir, wheel), path.join(PUBLIC_LIBS, wheel));
  const manifest = upsertLib({ package: pkg, wheel, ...(importHint ? { import: importHint } : {}) }, foundation);

  console.log(
    JSON.stringify(
      {
        ok: true,
        package: pkg,
        source: isGitSource(source) ? "git" : "local",
        sourceDir: path.relative(REPO_ROOT, sourceDir),
        wheel,
        hostedAt: `/cad-libs/${wheel}`,
        foundation,
        libs: manifest.libs.length,
      },
      null,
      2
    )
  );
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
