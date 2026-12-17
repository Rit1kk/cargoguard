import {
  CircleGeometry, Color, DirectionalLight, GridHelper, HemisphereLight,
  Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createTransportCase } from './transportCase.js'

import { createCaseMotion } from './caseMotion.js'

const keyboard = {
  ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
  '+': 'in', '=': 'in', '-': 'out', Home: 'reset',
}

export function createCaseViewer(mount, onStatus) {
  let renderer
  try {
    renderer = new WebGLRenderer({ antialias: false, powerPreference: 'low-power' })
  } catch {
    onStatus('fallback')
    return null
  }

  const surface = renderer.domElement
  surface.tabIndex = 0
  surface.setAttribute('aria-label', 'Orbit the case with arrow keys, zoom with plus or minus, and reset with Home')
  mount.append(surface)
  const scene = new Scene()
  scene.background = new Color('#191c1e')
  const camera = new PerspectiveCamera(43, 1, 0.1, 35)
  camera.position.set(3.46, 2.76, 5.51)
  const controls = new OrbitControls(camera, surface)
  controls.target.set(0, 0.48, 0)
  controls.enablePan = false
  controls.enableDamping = true
  controls.dampingFactor = 0.19
  controls.minDistance = 4.1
  controls.maxDistance = 11
  controls.minPolarAngle = 0.22
  controls.maxPolarAngle = Math.PI * 0.48
  controls.update()
  controls.saveState()
  const framingCamera = camera.clone()
  const framingDistance = camera.position.distanceTo(controls.target)

  const { pose, lid } = createTransportCase()
  scene.add(pose, new HemisphereLight('#e9edf2', '#494743', 2.15))
  const key = new DirectionalLight('#fff3e3', 2.5)
  key.position.set(-3, 6, 5)
  const rim = new DirectionalLight('#d8e1e8', 1.25)
  rim.position.set(3, 4, -5)
  scene.add(key, rim)

  const grid = new GridHelper(15, 26, '#363b3e', '#2c3033')
  grid.position.y = -0.72
  const contact = new Mesh(new CircleGeometry(1, 28), new MeshBasicMaterial({ color: '#161819' }))
  contact.rotation.x = -Math.PI / 2
  contact.scale.set(2.17, 1.42, 1)
  contact.position.y = -0.711
  scene.add(grid, contact)

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const caseMotion = createCaseMotion(pose, lid)
  let frame = null
  let lastTime = null
  let lost = false
  let needsFraming = true
  const bounds = []
  const projected = new Vector3()
  pose.traverse((part) => {
    if (!part.isMesh) return
    part.geometry.computeBoundingBox()
    const { min, max } = part.geometry.boundingBox
    const corners = []
    for (const x of [min.x, max.x]) {
      for (const y of [min.y, max.y]) {
        for (const z of [min.z, max.z]) corners.push(new Vector3(x, y, z))
      }
    }
    bounds.push({ part, corners })
  })

  function frameCase() {
    framingCamera.position.copy(camera.position).sub(controls.target).setLength(framingDistance).add(controls.target)
    framingCamera.quaternion.copy(camera.quaternion)
    framingCamera.updateMatrixWorld()
    pose.updateMatrixWorld(true)
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity, lowest = Infinity
    for (const { part, corners } of bounds) {
      for (const corner of corners) {
        projected.copy(corner).applyMatrix4(part.matrixWorld)
        lowest = Math.min(lowest, projected.y)
        projected.project(framingCamera)
        left = Math.min(left, projected.x)
        right = Math.max(right, projected.x)
        bottom = Math.min(bottom, projected.y)
        top = Math.max(top, projected.y)
      }
    }
    // Fit the articulated silhouette at the default distance. Manual dolly
    // still changes the actual camera distance.
    camera.zoom = Math.min(1.48 / (right - left), 1.64 / (top - bottom))
    const { width, height } = camera.view
    camera.setViewOffset(width, height,
      (left + right) * camera.zoom * width / 4,
      -(bottom + top) * camera.zoom * height / 4 - height * 0.025,
      width, height)
    // Keep the reference floor underneath the case when an orientation tips it.
    grid.position.y = Math.min(-0.72, lowest - 0.025)
    contact.position.y = grid.position.y + 0.009
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    lastTime = null
  }

  function redraw() {
    if (frame === null && !lost && !document.hidden) frame = requestAnimationFrame(render)
  }

  function onOrbitChange() {
    needsFraming = true
    redraw()
  }

  function render(time) {
    frame = null
    const elapsed = lastTime === null ? 1 / 60 : Math.min((time - lastTime) / 1000, 0.05)
    const amount = motion.matches ? 1 : 1 - Math.exp(-elapsed * 10)
    const moving = caseMotion.advance(amount)
    controls.update()
    if (moving || needsFraming) frameCase()
    needsFraming = moving
    renderer.render(scene, camera)
    if (moving) redraw()
    lastTime = frame === null ? null : time
  }

  function setTelemetry({ reading, readingSource }) {
    caseMotion.setPacket(reading, readingSource)
    needsFraming = true
    redraw()
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = mount
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(1_000_000 / (width * height))))
    renderer.setSize(width, height, false)
    camera.setViewOffset(width, height, 0, 0, width, height)
    framingCamera.aspect = width / height
    framingCamera.updateProjectionMatrix()
    needsFraming = true
    redraw()
  }

  const commands = {
    left: () => controls.rotateLeft(0.31), right: () => controls.rotateLeft(-0.31),
    up: () => controls.rotateUp(0.24), down: () => controls.rotateUp(-0.24),
    in: () => controls.dollyIn(0.84), out: () => controls.dollyOut(0.84),
    reset: () => {
      // Flush residual orbit movement before restoring the saved camera.
      controls.enableDamping = false
      controls.update()
      controls.reset()
      controls.enableDamping = !motion.matches
    },
  }

  function cameraCommand(command) {
    if (!lost) commands[command]?.()
  }

  function onKeyDown(event) {
    const command = keyboard[event.key]
    if (!command) return
    event.preventDefault()
    cameraCommand(command)
  }

  function onVisibility() {
    if (document.hidden) stop()
    else redraw()
  }

  function onMotionChange() {
    controls.enableDamping = !motion.matches
    redraw()
  }

  function onContextLost(event) {
    event.preventDefault()
    lost = true
    stop()
    onStatus('fallback')
  }

  function onContextRestored() {
    lost = false
    onStatus('ready')
    resize()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(mount)
  controls.addEventListener('change', onOrbitChange)
  surface.addEventListener('keydown', onKeyDown)
  surface.addEventListener('webglcontextlost', onContextLost)
  surface.addEventListener('webglcontextrestored', onContextRestored)
  document.addEventListener('visibilitychange', onVisibility)
  motion.addEventListener('change', onMotionChange)
  onMotionChange()
  resize()
  onStatus('ready')

  function dispose() {
    stop()
    observer.disconnect()
    motion.removeEventListener('change', onMotionChange)
    document.removeEventListener('visibilitychange', onVisibility)
    surface.removeEventListener('keydown', onKeyDown)
    surface.removeEventListener('webglcontextlost', onContextLost)
    surface.removeEventListener('webglcontextrestored', onContextRestored)
    controls.removeEventListener('change', onOrbitChange)
    controls.dispose()
    const materials = new Set()
    scene.traverse((object) => {
      object.geometry?.dispose()
      if (object.material) materials.add(object.material)
    })
    materials.forEach((material) => material.dispose())
    renderer.dispose()
    renderer.forceContextLoss()
    surface.remove()
  }

  return { setTelemetry, cameraCommand, dispose }
}
