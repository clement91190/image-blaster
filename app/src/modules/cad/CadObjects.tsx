import { useMemo } from 'react'
import type { WorldObjectAsset, WorldObjectPlacement } from '../../types/world'
import { getInitialPlacements } from '../scene/placements'
import { CadObject } from './CadObject'

interface Props {
  objects: WorldObjectAsset[]
  placements?: WorldObjectPlacement[]
}

/**
 * Renders every placed CAD object (object.json `render: "cad"`) live in the
 * world via Pyodide + kernel-api. Runs alongside ObjectGrid (which owns GLB
 * objects + physics); CAD objects are visual placements only.
 */
export function CadObjects({ objects, placements }: Props) {
  const cadObjects = useMemo(() => objects.filter((object) => object.render === 'cad'), [objects])

  const rendered = useMemo(() => {
    const assetsById = new Map<string, WorldObjectAsset>()
    for (const object of cadObjects) {
      assetsById.set(object.id, object)
      assetsById.set(object.assetId, object)
      assetsById.set(object.baseObjectId, object)
      assetsById.set(`${object.sourceWorldSlug}/${object.baseObjectId}`, object)
    }
    return getInitialPlacements(cadObjects, placements).flatMap((placement) => {
      const asset =
        assetsById.get(placement.assetId ?? placement.objectId) ?? assetsById.get(placement.objectId)
      if (!asset?.url) return []
      return [{ placement, asset }]
    })
  }, [cadObjects, placements])

  if (!rendered.length) return null

  return (
    <>
      {rendered.map(({ placement, asset }) => (
        <CadObject
          key={placement.instanceId}
          url={asset.url}
          position={placement.position}
          rotation={placement.rotation}
          scale={placement.scale}
          onError={(error) => console.warn(`CAD object "${asset.id}" failed to render.`, error)}
        />
      ))}
    </>
  )
}
