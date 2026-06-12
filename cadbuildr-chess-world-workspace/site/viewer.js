import * as THREE from 'https://esm.sh/three@0.180.0'
import { OrbitControls } from 'https://esm.sh/three@0.180.0/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'https://esm.sh/three@0.180.0/examples/jsm/loaders/GLTFLoader.js'

const root = document.getElementById('app')
const status = document.getElementById('asset-status')
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x17351f)
scene.fog = new THREE.FogExp2(0x2f5f38, 0.006)

const camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 1000)
camera.position.set(88, 78, 112)

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.35
root.appendChild(renderer.domElement)

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, 50, 0)
controls.enableDamping = true

scene.add(new THREE.AmbientLight(0xffffff, 1.1))
scene.add(new THREE.HemisphereLight(0xf8ffd8, 0x4b301d, 2.6))
const sun = new THREE.DirectionalLight(0xfff0b5, 4.8)
sun.position.set(80, 130, 90)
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

function mat(color, roughness = 0.8, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness })
}

function label(text, pos) {
  const spriteCanvas = document.createElement('canvas')
  spriteCanvas.width = 512
  spriteCanvas.height = 128
  const ctx = spriteCanvas.getContext('2d')
  ctx.fillStyle = 'rgba(6, 18, 9, 0.82)'
  ctx.roundRect(8, 8, 496, 112, 28)
  ctx.fill()
  ctx.strokeStyle = '#f8e8a0'
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.fillStyle = '#fff7ce'
  ctx.font = 'bold 44px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 256, 66)
  const texture = new THREE.CanvasTexture(spriteCanvas)
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true }))
  sprite.position.set(...pos)
  sprite.scale.set(44, 11, 1)
  scene.add(sprite)
  return sprite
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
  const trunk = mat(0x6d3f21, 0.72)
  const leafPalette = [0x2f7f3b, 0x3d9a45, 0x1f6f34, 0x7aa23f]
  for (let i = 0; i < 120; i++) {
    const angle = (i / 120) * Math.PI * 2 + (i % 7) * 0.07
    const radius = 95 + (i % 37) * 3.6
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius
    const h = 18 + (i % 9) * 2.2
    cyl('forest-tree-trunk', 1.5, h, [x, h / 2, z], trunk)
    const leaves = mat(leafPalette[i % leafPalette.length], 0.86)
    const crown = new THREE.Mesh(new THREE.ConeGeometry(8 + (i % 4), 24 + (i % 6) * 3, 9), leaves)
    crown.position.set(x, h + 11, z)
    crown.castShadow = true
    crown.receiveShadow = true
    scene.add(crown)
  }
}

function addPiece(name, x, z, material, height, accent = false) {
  const group = new THREE.Group()
  group.name = name
  const base = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.4, 2.0, 32), material)
  base.position.y = 0
  const body = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, height, 32), material)
  body.position.y = height / 2 + 1
  const head = new THREE.Mesh(new THREE.SphereGeometry(accent ? 3.2 : 2.7, 24, 16), material)
  head.position.y = height + 3.2
  for (const mesh of [base, body, head]) {
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
  }
  group.position.set(x, 56, z)
  scene.add(group)
  return group
}

function addPlaceholderChessScene() {
  const wood = mat(0xb86f35, 0.58)
  const darkWood = mat(0x633517, 0.68)
  const white = mat(0xfff6da, 0.36)
  const black = mat(0x14181f, 0.42)
  const gold = mat(0xffcf5d, 0.32, 0.08)
  const boardLight = mat(0xf0d18a, 0.48)
  const boardDark = mat(0x704326, 0.56)

  box('large-wood-table-top', [168, 10, 128], [0, 42, 0], wood)
  box('table-front-apron', [166, 9, 5], [0, 34, 63], darkWood)
  box('table-side-apron', [5, 9, 126], [84, 34, 0], darkWood)
  for (const x of [-68, 68]) for (const z of [-50, 50]) cyl('chunky-table-leg', 5.5, 84, [x, 0, z], darkWood)

  const chairWood = mat(0xd4552d, 0.5)
  const chairDark = mat(0x7a2516, 0.62)
  box('visible-chair-seat', [70, 10, 58], [-10, 29, 108], chairWood)
  box('visible-chair-back', [72, 78, 9], [-10, 71, 144], chairWood)
  box('chair-top-rail', [78, 9, 9], [-10, 110, 144], chairDark)
  box('chair-left-arm', [8, 8, 62], [-50, 54, 108], chairDark)
  box('chair-right-arm', [8, 8, 62], [30, 54, 108], chairDark)
  for (const x of [-42, 22]) for (const z of [88, 128]) cyl('visible-chair-leg', 4, 58, [x, 0, z], chairDark)

  box('raised-chess-board-base', [104, 4, 104], [0, 50.8, 0], gold)
  const square = 12
  for (let f = 0; f < 8; f++) for (let r = 0; r < 8; r++) {
    box('big-visible-board-square', [square, 1.5, square], [(f - 3.5) * square, 54, (r - 3.5) * square], (f + r) % 2 ? boardDark : boardLight)
  }

  const back = ['rook','knight','bishop','queen','king','bishop','knight','rook']
  for (const [side, zBack, zPawn, material] of [['white', -42, -30, white], ['black', 42, 30, black]]) {
    for (let i = 0; i < 8; i++) {
      const x = (i - 3.5) * square
      const isRoyal = back[i] === 'king' || back[i] === 'queen'
      addPiece(`${side}-${back[i]}`, x, zBack, material, isRoyal ? 13.5 : 10.5, isRoyal)
      addPiece(`${side}-pawn`, x, zPawn, material, 7.5)
    }
  }

  const spotlight = new THREE.SpotLight(0xfff0bf, 260, 230, Math.PI / 5, 0.35, 1.2)
  spotlight.position.set(-30, 130, 55)
  spotlight.target.position.set(0, 55, 0)
  scene.add(spotlight)
  scene.add(spotlight.target)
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

const piecePlacements = [
  ['rook', -42, -42], ['knight', -30, -42], ['bishop', -18, -42], ['queen', -6, -42], ['king', 6, -42], ['bishop', 18, -42], ['knight', 30, -42], ['rook', 42, -42],
  ['pawn', -42, -30], ['pawn', -30, -30], ['pawn', -18, -30], ['pawn', -6, -30], ['pawn', 6, -30], ['pawn', 18, -30], ['pawn', 30, -30], ['pawn', 42, -30],
]

function prepareLoadedScene(object) {
  object.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true
      o.receiveShadow = true
    }
  })
  return object
}

async function loadGlb(loader, url) {
  return new Promise((resolve, reject) => {
    loader.load(url, (gltf) => resolve(prepareLoadedScene(gltf.scene)), undefined, reject)
  })
}

async function loadCadGlbs() {
  const loader = new GLTFLoader()
  let loaded = 0

  const worldLoaded = await loadIfPresent('./assets/world/forest-world.glb', async (url) => {
    scene.add(await loadGlb(loader, url))
    loaded++
  })
  if (!worldLoaded) addProceduralForest()

  for (const asset of ['table.glb', 'chair.glb', 'board.glb']) {
    await loadIfPresent('./assets/chess/' + asset, async (url) => {
      scene.add(await loadGlb(loader, url))
      loaded++
    })
  }

  for (const side of ['white', 'black']) {
    const sign = side === 'white' ? 1 : -1
    for (const [piece, x, z] of piecePlacements) {
      await loadIfPresent(`./assets/chess/pieces/${side}-${piece}.glb`, async (url) => {
        const object = await loadGlb(loader, url)
        object.position.set(x, 55, z * sign)
        scene.add(object)
        loaded++
      })
    }
  }

  return loaded
}

async function boot() {
  const glbs = await loadCadGlbs()
  if (glbs < 36) {
    addPlaceholderChessScene()
    status.textContent = `partial GLB set loaded (${glbs}/36); procedural fallback added`
  } else {
    status.textContent = 'generated CADBuildr chess/table/chair GLBs + forest world loaded'
  }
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
