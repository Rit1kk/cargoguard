import {
  CircleGeometry, Color, DirectionalLight, GridHelper, HemisphereLight,
  MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer,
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
  scene.background = new Color('#191b1d')
  const camera = new PerspectiveCamera(43, 1, 0.1, 35)
  camera.position.set(3.57, 3.04, 5.17)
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

  const { pose, lid } = createTransportCase()
  scene.add(pose, new HemisphereLight('#e9edf2', '#44403c', 2))
  const key = new DirectionalLight('#fff3e3', 2.35)
  key.position.set(-3, 7, 4)
  const rim = new DirectionalLight('#d8e1e8', 1.15)
  rim.position.set(3, 4, -5)
  scene.add(key, rim)

  const grid = new GridHelper(14, 22, '#303335', '#252729')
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

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame)
    frame = null
    lastTime = null
  }

  function redraw() {
    if (frame === null && !lost && !document.hidden) frame = requestAnimationFrame(render)
  }

  function render(time) {
    frame = null
    const elapsed = lastTime === null ? 1 / 60 : Math.min((time - lastTime) / 1000, 0.05)
    const amount = motion.matches ? 1 : 1 - Math.exp(-elapsed * 10)
    const moving = caseMotion.advance(amount)
    controls.update()
    renderer.render(scene, camera)
    if (moving) redraw()
    lastTime = frame === null ? null : time
  }

  function setTelemetry({ reading, readingSource }) {
    caseMotion.setPacket(reading, readingSource)
    redraw()
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = mount
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25, Math.sqrt(1_000_000 / (width * height))))
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.fov = MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(21.5)) / Math.min(camera.aspect, 1)))
    camera.updateProjectionMatrix()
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
  controls.addEventListener('change', redraw)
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
    controls.removeEventListener('change', redraw)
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
