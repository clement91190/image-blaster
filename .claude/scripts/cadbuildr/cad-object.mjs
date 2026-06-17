#!/usr/bin/env node
// Register a CADBuildr Foundation script as an image-blaster CAD object.
//
// Unlike 3D objects (which bake a .glb), a CAD object stores ONLY its Foundation
// Python. The image-blaster viewer runs that Python in-browser via Pyodide,
// captures the DAG, and meshes it live through kernel-api (no GLB, nothing baked).
//
// This script validates the Foundation file locally first (show_dag must build a
// valid DAG — no token, offline), then copies it into the world's object dir and
// writes object.json (render: "cad") + hidden request provenance.
//
// Usage:
//   node .claude/scripts/cadbuildr/cad-object.mjs \
//     --world <slug> --object-id <id> --python <path-to-foundation.py> \
//     [--name "Display Name"] [--description "..."] [--regenerate]

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ensureDir,
  one,
  parseArgs,
  pathExists,
  readJson,
  writeJson
} from "../asset-pipeline/fal-queue.mjs";
import {
  artifactPath,
  buildRequestSummary,
  nextIndex,
  requestPath
} from "../asset-pipeline/request-metadata.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "../../..");
const VALIDATOR = path.join(SCRIPT_DIR, "foundation_dag.py");

// Prefer the repo-local venv (created by cad-lib.mjs) so parts that import an
// acquired CADBuildr library validate; fall back to system python3.
function resolvePython() {
  if (process.env.CADBUILDR_PYTHON) return process.env.CADBUILDR_PYTHON;
  const venvPython = path.join(REPO_ROOT, ".cadbuildr-libs", ".venv", "bin", "python");
  return fs.existsSync(venvPython) ? venvPython : "python3";
}
const PYTHON = resolvePython();

function nowIso() {
  return new Date().toISOString();
}

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function titleFromSlug(slug) {
  return slug
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function validateFoundation(pythonFile) {
  const result = spawnSync(PYTHON, [VALIDATOR, pythonFile], {
    cwd: REPO_ROOT,
    encoding: "utf8"
  });
  if (result.error) {
    throw new Error(`Could not run ${PYTHON}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || "").trim();
    throw new Error(`Foundation validation failed:\n${detail}`);
  }
  try {
    return JSON.parse(result.stdout.trim().split("\n").at(-1));
  } catch {
    return { ok: true, raw: result.stdout.trim() };
  }
}

async function main() {
  const { flags } = parseArgs();
  const world = one(flags, "world");
  const pythonInput = one(flags, "python") || one(flags, "py");
  let objectId = one(flags, "object-id") || one(flags, "object");

  if (!world) throw new Error("--world <slug> is required.");
  if (!pythonInput) throw new Error("--python <path-to-foundation.py> is required.");

  const pythonFile = path.resolve(pythonInput);
  if (!(await pathExists(pythonFile))) {
    throw new Error(`Foundation file not found: ${pythonFile}`);
  }
  if (!objectId) objectId = slugify(path.basename(pythonFile, path.extname(pythonFile)));
  objectId = slugify(objectId);
  if (!objectId) throw new Error("Could not derive a valid --object-id.");

  // 1. Local correctness gate: the Foundation script must build a valid DAG.
  const validation = validateFoundation(pythonFile);

  // 2. Register the object: copy the .py under an indexed name and write intent.
  const objectDir = path.join(REPO_ROOT, "worlds", world, "output", objectId);
  await ensureDir(objectDir);

  const regenerate = flags.regenerate === true;
  const objectJsonPath = path.join(objectDir, "object.json");
  const existing = await readJson(objectJsonPath).catch(() => undefined);

  const index = regenerate ? await nextIndex(objectDir, objectId) : 0;
  const pyDest = artifactPath(objectDir, index, objectId, ".py");
  await copyFile(pythonFile, pyDest);

  const name =
    one(flags, "name") || existing?.object?.name || titleFromSlug(objectId);
  const description =
    one(flags, "description") || existing?.object?.description || "";

  const object = {
    id: objectId,
    name,
    description,
    render: "cad",
    cad: {
      runtime: "pyodide",
      python: path.basename(pyDest),
      entry: "show"
    },
    generate_as_3d_object: false,
    working_dir: path.relative(REPO_ROOT, objectDir),
    ...(existing?.object?.materials ? { materials: existing.object.materials } : {}),
    ...(existing?.object?.source_images
      ? { source_images: existing.object.source_images }
      : {})
  };

  await writeJson(objectJsonPath, {
    schema_version: 1,
    world,
    object,
    updated_at: nowIso()
  });

  // 3. Provenance, matching the hidden indexed-request convention.
  const summary = buildRequestSummary({
    kind: "cad-object",
    provider: "cadbuildr-foundation",
    endpoint: "show_dag (local)",
    metadata: { world, object_id: objectId, runtime: "pyodide" },
    inputFiles: [path.relative(REPO_ROOT, pythonFile)],
    outputFiles: [path.relative(REPO_ROOT, pyDest)],
    result: validation,
    extra: {
      object_json: path.relative(REPO_ROOT, objectJsonPath),
      artifact: path.relative(REPO_ROOT, pyDest)
    }
  });
  await writeJson(requestPath(objectDir, index, objectId, "model"), summary);

  console.log(
    JSON.stringify(
      {
        ok: true,
        world,
        objectId,
        index,
        python: path.relative(REPO_ROOT, pyDest),
        objectJson: path.relative(REPO_ROOT, objectJsonPath),
        validation
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
