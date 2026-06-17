import { Suspense, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { CadProvider } from '../modules/cad/CadProvider'
import { CadObject } from '../modules/cad/CadObject'
import chessScene from '../../demos/tribute/chessScene.py?raw'

// A homage to the original image-blaster repo: a full chess set on a table,
// authored entirely as CADBuildr Foundation geometry and rendered live in the
// browser (Pyodide -> kernel-api). No GLB is loaded — the Python IS the asset.

export function Tribute() {
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="relative w-full h-screen bg-black text-white">
      <Canvas camera={{ position: [460, 360, 470], fov: 42, near: 1, far: 4000 }}>
        <color attach="background" args={['#0b0f14']} />
        <hemisphereLight args={['#dfe7f2', '#1a1f29', 1.1]} />
        <directionalLight position={[300, 520, 240]} intensity={2.4} />
        <directionalLight position={[-260, 180, -200]} intensity={0.5} />
        <mesh rotation-x={-Math.PI / 2} position-y={0}>
          <planeGeometry args={[6000, 6000]} />
          <meshStandardMaterial color="#10161d" roughness={1} />
        </mesh>
        <Suspense fallback={null}>
          <CadProvider>
            <CadObject python={chessScene} onError={(e) => setError(e.message)} />
          </CadProvider>
        </Suspense>
        <OrbitControls target={[0, 130, 0]} enableDamping minDistance={120} maxDistance={2000} />
      </Canvas>

      <aside className="absolute left-5 top-5 max-w-sm rounded-2xl border border-white/15 bg-black/55 px-4 py-3 backdrop-blur">
        <h1 className="text-base font-semibold tracking-wide">image-blaster × CADBuildr</h1>
        <p className="mt-1 text-sm leading-snug text-white/75">
          A tribute scene — a full chess set on a table, authored as parametric CADBuildr Foundation
          geometry and meshed live in the browser. No baked GLB; the Python is the asset.
        </p>
        {error ? (
          <p className="mt-2 text-xs leading-snug text-amber-300">
            Live mesh needs a kernel-api endpoint. Set <code>VITE_KERNEL_API_BASE_URL</code> (and a
            session token for the hosted endpoint) in <code>.env</code>.
            <br />
            <span className="text-white/50">{error}</span>
          </p>
        ) : (
          <p className="mt-2 text-xs text-white/45">building geometry via Pyodide…</p>
        )}
      </aside>
    </div>
  )
}
