import {
  initializeCadPyodideRuntime,
  runCadPythonCode,
  type PyodideLike,
} from '@cadbuildr/cad-pyodide-runtime'
import type { KernelDag } from '@cadbuildr/cad-kernel-r3f'
import { loadPyodide } from 'pyodide'

// One shared in-browser CADBuildr Foundation runtime for the whole app. Pyodide
// + the foundation wheel boot once (lazily); every CAD object runs its Python
// through the same interpreter. Pyodide is single-threaded, so runs are
// serialized through a queue.

const PYODIDE_VERSION = '0.29.4'
const PYODIDE_INDEX_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`
// The runtime defaults the package name to "foundation-core" (which is not on
// PyPI) — the published Foundation distribution is "cadbuildr-foundation",
// imported as "cadbuildr.foundation".
const FOUNDATION_PACKAGE_NAME = 'cadbuildr-foundation'
const FOUNDATION_IMPORT_PATH = 'cadbuildr.foundation'
const FOUNDATION_VERSION = '^0.2.0'
const BASE_URL = import.meta.env.BASE_URL || '/'

// Manifest of CADBuildr libraries acquired with cad-lib.mjs (served from
// public/cad-libs). The browser micropip-installs the same libraries the local
// validation gate used, at the same Foundation version.
interface CadLib {
  package: string
  wheel?: string
  pypi?: string
}
interface CadLibsManifest {
  foundation?: string
  libs?: CadLib[]
}

let runtimePromise: Promise<PyodideLike> | null = null
let queue: Promise<unknown> = Promise.resolve()

async function loadManifest(): Promise<CadLibsManifest> {
  try {
    const response = await fetch(`${BASE_URL}cad-libs/manifest.json`, { cache: 'no-store' })
    if (!response.ok) return {}
    const data = (await response.json()) as CadLibsManifest
    return { foundation: data.foundation, libs: Array.isArray(data.libs) ? data.libs : [] }
  } catch {
    return {}
  }
}

// The runtime patches `builtins.show` to capture the DAG, but parts call
// `from cadbuildr.foundation import show` — which binds the real Foundation
// `show`, so the hook never fires. Prepend a rebind of the module's `show` (and
// dag_utils.show) to the capture hook before every script, so the import picks
// it up. (Per-call rather than once at boot, to be robust to module re-imports.)
const SHOW_REBIND = [
  'import builtins as _ib_builtins',
  'from importlib import import_module as _ib_import_module',
  `_ib_import_module(${JSON.stringify(FOUNDATION_IMPORT_PATH)}).show = _ib_builtins.show`,
  'try:',
  `    _ib_import_module(${JSON.stringify(`${FOUNDATION_IMPORT_PATH}.dag_utils`)}).show = _ib_builtins.show`,
  'except Exception:',
  '    pass',
  '',
].join('\n')

async function installLibs(pyodide: PyodideLike, libs: CadLib[]): Promise<void> {
  if (!libs.length) return
  const specs = libs
    .map((lib) => (lib.wheel ? new URL(`${BASE_URL}cad-libs/${lib.wheel}`, location.origin).href : lib.pypi))
    .filter((spec): spec is string => Boolean(spec))
  if (!specs.length) return
  // deps=False: Foundation is already installed by initializeCadPyodideRuntime.
  const pySpecs = `[${specs.map((spec) => JSON.stringify(spec)).join(', ')}]`
  await pyodide.runPythonAsync(
    `import micropip\nfor _spec in ${pySpecs}:\n    await micropip.install(_spec, deps=False)`,
  )
}

function boot(): Promise<PyodideLike> {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const manifest = await loadManifest()
      const pyodide = await initializeCadPyodideRuntime({
        loadPyodide: (config) =>
          loadPyodide({ indexURL: config.indexURL }) as unknown as Promise<PyodideLike>,
        indexURL: PYODIDE_INDEX_URL,
        packages: {
          foundation: manifest.foundation ?? FOUNDATION_VERSION,
          foundationPackageName: FOUNDATION_PACKAGE_NAME,
        },
        foundationImportPath: FOUNDATION_IMPORT_PATH,
      })
      await installLibs(pyodide, manifest.libs ?? [])
      return pyodide
    })().catch((error) => {
      // Allow a later retry if the boot failed (offline, CDN hiccup, …).
      runtimePromise = null
      throw error
    })
  }
  return runtimePromise
}

/** Run a Foundation Python string and return the captured kernel DAG. */
export async function runCadToDag(python: string): Promise<KernelDag | null> {
  const pyodide = await boot()
  const run = queue.then(async () => {
    const { dag } = await runCadPythonCode(pyodide, SHOW_REBIND + python, {
      foundationImportPath: FOUNDATION_IMPORT_PATH,
    })
    return (dag as KernelDag | null) ?? null
  })
  // Keep the queue going even if this run rejects.
  queue = run.catch(() => undefined)
  return run
}
