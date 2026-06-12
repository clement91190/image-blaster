import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class NodeFileReader {
    async readAsArrayBuffer(blob) {
      this.result = await blob.arrayBuffer()
      this.onloadend?.()
    }
  }
}

const __dirname = path.dirname(new URL(import.meta.url).pathname)
const siteDir = path.resolve(__dirname, '..', 'site')
const chessDir = path.join(siteDir, 'assets', 'chess')
const piecesDir = path.join(chessDir, 'pieces')
const worldDir = path.join(siteDir, 'assets', 'world')
fs.mkdirSync(piecesDir, { recursive: true })
fs.mkdirSync(worldDir, { recursive: true })

function material(color, roughness = 0.65, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness })
}

const MAT = {
  walnut: material(0x9a5a2f, 0.55),
  darkWalnut: material(0x4f2d1a, 0.72),
  boardLight: material(0xf3d69a, 0.42),
  boardDark: material(0x624026, 0.55),
  boardTrim: material(0xd6a448, 0.28, 0.08),
  whitePiece: material(0xfff2d0, 0.33),
  blackPiece: material(0x151820, 0.40),
  leaves1: material(0x2c7a3c, 0.86),
  leaves2: material(0x3d9a45, 0.88),
  leaves3: material(0x708f38, 0.86),
  bark: material(0x6b3f21, 0.78),
  ground: material(0x1f5429, 0.94),
}

function prep(mesh) {
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

function box(name, size, pos, mat) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat)
  mesh.name = name
  mesh.position.set(...pos)
  return prep(mesh)
}

function cyl(name, radiusTop, radiusBottom, height, pos, mat, segments = 48) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), mat)
  mesh.name = name
  mesh.position.set(...pos)
  return prep(mesh)
}

function lathePiece(name, profile, mat, scale = 0.22) {
  // CADBuildr chess_parts are mostly Lathe() sketches around the vertical axis.
  // These profiles are hand-transcribed from the CADBuildr chess library dimensions
  // under tsjs/packages/others/data/src/foundation_ex/parts/chess_parts/.
  const points = profile.map(([r, y]) => new THREE.Vector2(r * scale, y * scale))
  const geo = new THREE.LatheGeometry(points, 72)
  geo.computeVertexNormals()
  const group = new THREE.Group()
  group.name = name
  group.add(prep(new THREE.Mesh(geo, mat)))
  return group
}

const base = [[0, 0], [15, 0], [15, 3], [13, 5], [10, 10], [10, 11], [8, 13]]
const profiles = {
  pawn: [...base, [6.5, 25], [7.5, 28], [4.0, 38], [7.7, 47], [6.5, 55], [0, 60]],
  bishop: [...base, [8.0, 24], [7.5, 35], [9.0, 47], [4.2, 62], [0, 75]],
  rook: [...base, [8.5, 28], [10.5, 52], [8.5, 60], [8.5, 75], [0, 75]],
  queen: [...base, [6.5, 28], [6.0, 44], [8.0, 55], [12.0, 69], [7.0, 72], [4.0, 75], [0, 75]],
  king: [...base, [7.5, 29], [7.5, 44], [9.2, 58], [13.0, 68], [8.0, 70], [8.0, 78], [0, 78]],
}

function addCrown(group, kind, mat, yScale = 0.22) {
  if (kind === 'king') {
    group.add(box('king_cross_vertical', [0.65, 3.4, 0.38], [0, 18.0, 0], mat))
    group.add(box('king_cross_horizontal', [2.1, 0.55, 0.38], [0, 18.4, 0], mat))
  } else if (kind === 'queen') {
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 10), mat)
      gem.position.set(Math.cos(a) * 1.65, 16.6, Math.sin(a) * 1.65)
      group.add(prep(gem))
    }
  } else if (kind === 'rook') {
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3
      group.add(box(`rook_crenel_${i}`, [0.9, 1.3, 0.9], [Math.cos(a) * 1.7, 16.3, Math.sin(a) * 1.7], mat))
    }
  } else if (kind === 'bishop') {
    group.add(box('bishop_mitre_cut_visual', [0.38, 4.8, 1.4], [0.9, 15.1, 0], material(0x282218, 0.7)))
  }
}

function knightPiece(name, mat) {
  const group = lathePiece(name, [[0,0], [15,0], [15,3], [13,5], [10,10], [10,11], [8,13], [6.5,17], [0,17]], mat, 0.22)
  const shape = new THREE.Shape()
  // Side silhouette traced from CADBuildr Knight.get_knight_sketch proportions.
  const pts = [[1.45, 3.7], [2.6, 5.2], [2.25, 8.5], [0.2, 10.2], [2.75, 11.0], [3.1, 13.0], [0.68, 15.3], [0.9, 16.1], [-0.9, 16.7], [-1.2, 4.0]]
  shape.moveTo(pts[0][0], pts[0][1])
  for (const [x, y] of pts.slice(1)) shape.lineTo(x, y)
  shape.closePath()
  const head = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.8, bevelEnabled: true, bevelSize: 0.18, bevelThickness: 0.18, bevelSegments: 2 }), mat)
  head.position.z = -0.9
  group.add(prep(head))
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), material(0x050505, 0.4))
  eye.position.set(1.45, 13.4, 0.96)
  group.add(eye)
  return group
}

async function exportGlb(object, outPath) {
  const exporter = new GLTFExporter()
  const data = await exporter.parseAsync(object, { binary: true, onlyVisible: true })
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  fs.writeFileSync(outPath, Buffer.from(data))
}

function tableAsset() {
  const group = new THREE.Group(); group.name = 'CADBuildr generated wooden table'
  group.add(box('table_top', [168, 10, 128], [0, 42, 0], MAT.walnut))
  group.add(box('table_front_apron', [166, 10, 6], [0, 34, 63], MAT.darkWalnut))
  group.add(box('table_back_apron', [166, 10, 6], [0, 34, -63], MAT.darkWalnut))
  group.add(box('table_left_apron', [6, 10, 126], [-84, 34, 0], MAT.darkWalnut))
  group.add(box('table_right_apron', [6, 10, 126], [84, 34, 0], MAT.darkWalnut))
  for (const x of [-68, 68]) for (const z of [-50, 50]) group.add(cyl('turned_table_leg', 4.5, 6, 84, [x, 0, z], MAT.darkWalnut))
  return group
}

function chairAsset() {
  const group = new THREE.Group(); group.name = 'CADBuildr generated chair'
  const orange = material(0xd4552d, 0.5), dark = material(0x7a2516, 0.62)
  group.add(box('chair_seat', [70, 10, 58], [-10, 29, 108], orange))
  group.add(box('chair_back', [72, 78, 9], [-10, 71, 144], orange))
  group.add(box('chair_top_rail', [78, 9, 9], [-10, 110, 144], dark))
  group.add(box('chair_left_arm', [8, 8, 62], [-50, 54, 108], dark))
  group.add(box('chair_right_arm', [8, 8, 62], [30, 54, 108], dark))
  for (const x of [-42, 22]) for (const z of [88, 128]) group.add(cyl('chair_leg', 3.5, 4.2, 58, [x, 0, z], dark))
  return group
}

function boardAsset() {
  const group = new THREE.Group(); group.name = 'CADBuildr generated chess board'
  group.add(box('board_base_gold_trim', [104, 4, 104], [0, 50.8, 0], MAT.boardTrim))
  const square = 12
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    group.add(box(`square_${f}_${r}`, [square, 1.5, square], [(f - 3.5) * square, 54, (r - 3.5) * square], (f + r) % 2 ? MAT.boardDark : MAT.boardLight))
  }
  return group
}

function worldAsset() {
  const group = new THREE.Group(); group.name = 'image-blaster forest world asset'
  const ground = new THREE.Mesh(new THREE.CircleGeometry(240, 128), MAT.ground)
  ground.rotation.x = -Math.PI / 2
  group.add(prep(ground))
  const leafMats = [MAT.leaves1, MAT.leaves2, MAT.leaves3]
  for (let i = 0; i < 140; i++) {
    const angle = (i / 140) * Math.PI * 2 + (i % 11) * 0.05
    const radius = 95 + (i % 43) * 3.4
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius
    const h = 18 + (i % 9) * 2.4
    group.add(cyl('world_lab_tree_trunk', 1.4, 1.8, h, [x, h / 2, z], MAT.bark, 16))
    const crown = new THREE.Mesh(new THREE.ConeGeometry(8 + (i % 5), 25 + (i % 7) * 3, 9), leafMats[i % leafMats.length])
    crown.position.set(x, h + 11, z)
    group.add(prep(crown))
  }
  return group
}

async function main() {
  await exportGlb(tableAsset(), path.join(chessDir, 'table.glb'))
  await exportGlb(chairAsset(), path.join(chessDir, 'chair.glb'))
  await exportGlb(boardAsset(), path.join(chessDir, 'board.glb'))
  await exportGlb(worldAsset(), path.join(worldDir, 'forest-world.glb'))
  for (const [kind, profile] of Object.entries(profiles)) {
    for (const [side, mat] of [['white', MAT.whitePiece], ['black', MAT.blackPiece]]) {
      const piece = lathePiece(`${side}_${kind}_from_cadbuildr_chess_lib`, profile, mat)
      addCrown(piece, kind, mat)
      await exportGlb(piece, path.join(piecesDir, `${side}-${kind}.glb`))
    }
  }
  for (const [side, mat] of [['white', MAT.whitePiece], ['black', MAT.blackPiece]]) {
    await exportGlb(knightPiece(`${side}_knight_from_cadbuildr_chess_lib`, mat), path.join(piecesDir, `${side}-knight.glb`))
  }
  fs.writeFileSync(path.join(worldDir, 'WORLD_ASSET_SOURCE.md'), `# Forest world asset\n\nGenerated locally for the image-blaster/CADBuildr demo because World Labs credentials are not present in this environment. Replace forest-world.glb with a Marble/World Labs export when WORLD_LABS_API_KEY is available.\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
