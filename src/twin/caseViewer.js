import {
  CircleGeometry, Color, DirectionalLight, Euler, GridHelper, HemisphereLight,
  MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createTransportCase } from './transportCase.js'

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
  scene.background = new Color('#151a1d')
  const camera = new PerspectiveCamera(43, 1, 0.1, 35)
  camera.position.set(3.76, 2.91, 5.51)
  const controls = new OrbitControls(camera, surface)
  controls.target.set(0, 0.63, 0)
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
  scene.add(pose, new HemisphereLight('#f0f6fa', '#374044', 2.1))
  const key = new DirectionalLight('#ffecd9', 2.2)
  key.position.set(-3, 7, 4)
  const rim = new DirectionalLight('#a6c3d0', 1.1)
  rim.position.set(3, 4, -5)
  scene.add(key, rim)

  const grid = new GridHelper(15, 26, '#354041', '#263033')
  grid.position.y = -0.72
  const contact = new Mesh(new CircleGeometry(1, 28), new MeshBasicMaterial({ color: '#121719' }))
  contact.rotation.x = -Math.PI / 2
  contact.scale.set(2.17, 1.42, 1)
  contact.position.y = -0.711
  scene.add(grid, contact)

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let source
  let targetLid = 0
  const targetPose = new Quaternion()
  const angles = new Euler(0, 0, 0, 'ZXY')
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
    lid.rotation.x = MathUtils.lerp(lid.rotation.x, targetLid, amount)
    pose.quaternion.slerp(targetPose, amount)
    const lidMoving = Math.abs(lid.rotation.x - targetLid) > 0.001
    const poseMoving = pose.quaternion.angleTo(targetPose) > 0.001
    if (!lidMoving) lid.rotation.x = targetLid
    if (!poseMoving) pose.quaternion.copy(targetPose)
    controls.update()
    renderer.render(scene, camera)
    if (lidMoving || poseMoving) redraw()
    lastTime = frame === null ? null : time
  }

  function setTelemetry({ lidOpen, pitch, roll, readingSource }) {
    const knownPose = pitch !== null && roll !== null
    targetLid = lidOpen === true ? -MathUtils.degToRad(103) : 0
    angles.set(knownPose ? MathUtils.degToRad(pitch % 360) : 0, 0,
      knownPose ? MathUtils.degToRad(roll % 360) : 0)
    targetPose.setFromEuler(angles)
    if (!knownPose || source !== readingSource) pose.quaternion.copy(targetPose)
    if (lidOpen === null || source !== readingSource) lid.rotation.x = targetLid
    source = readingSource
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
