import { useEffect, useState } from 'react'
import { MeshGroup, useCadbuildrRender } from '@cadbuildr/sdk-react'
import type { KernelDag } from '@cadbuildr/cad-kernel-r3f'
import type { Vec3Tuple } from '../../types/world'
import { runCadToDag } from './cadRuntime'

// CADBuildr Foundation parts are authored Z-up in millimetres; R3F is Y-up.
// MeshGroup applies this conversion via its rotation prop.
const CAD_Z_UP_TO_Y_UP: Vec3Tuple = [-Math.PI / 2, 0, 0]

interface Props {
  /** Inline Foundation Python source. */
  python?: string
  /** URL to a Foundation Python file (fetched as text). */
  url?: string
  position?: Vec3Tuple
  rotation?: Vec3Tuple
  scale?: Vec3Tuple
  onError?: (error: Error) => void
}

/**
 * Renders one CADBuildr part live inside an R3F <Canvas>: run the Foundation
 * Python (Pyodide) -> DAG -> kernel-api JSON mesh (per-part colors). Must be
 * mounted under a <CadProvider>. No GLB is involved.
 */
export function CadObject({
  python,
  url,
  position = [0, 0, 0],
  rotation = [0, 0, 0],
  scale = [1, 1, 1],
  onError,
}: Props) {
  const [source, setSource] = useState<string | undefined>(python)
  const [dag, setDag] = useState<KernelDag | null>(null)

  useEffect(() => {
    if (python !== undefined) {
      setSource(python)
      return
    }
    if (!url) return
    let cancelled = false
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Failed to load CAD source ${url}: ${response.status}`)
        return response.text()
      })
      .then((text) => {
        if (!cancelled) setSource(text)
      })
      .catch((error) => {
        if (!cancelled) onError?.(error instanceof Error ? error : new Error(String(error)))
      })
    return () => {
      cancelled = true
    }
  }, [python, url, onError])

  useEffect(() => {
    if (!source) return
    let cancelled = false
    runCadToDag(source)
      .then((nextDag) => {
        if (!cancelled) setDag(nextDag)
      })
      .catch((error) => {
        if (!cancelled) onError?.(error instanceof Error ? error : new Error(String(error)))
      })
    return () => {
      cancelled = true
    }
  }, [source, onError])

  const { meshPayload } = useCadbuildrRender({ dag })
  if (!meshPayload) return null

  return (
    <group position={position} rotation={rotation} scale={scale}>
      <MeshGroup meshPayload={meshPayload} position={[0, 0, 0]} rotation={CAD_Z_UP_TO_Y_UP} />
    </group>
  )
}
