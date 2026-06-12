import * as THREE from 'https://esm.sh/three@0.180.0'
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
