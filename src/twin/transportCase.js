import {
  BoxGeometry, CylinderGeometry, ExtrudeGeometry,
  Group, Mesh, MeshLambertMaterial, Path, Shape,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

function roundedOutline(path, width, depth, radius) {
  const x = width / 2, z = depth / 2, r = radius
  path.moveTo(-x + r, -z)
  path.lineTo(x - r, -z)
  path.quadraticCurveTo(x, -z, x, -z + r)
  path.lineTo(x, z - r)
  path.quadraticCurveTo(x, z, x - r, z)
  path.lineTo(-x + r, z)
  path.quadraticCurveTo(-x, z, -x, z - r)
  path.lineTo(-x, -z + r)
  path.quadraticCurveTo(-x, -z, -x + r, -z)
  return path
}

function roundedShell(width, depth, height, radius, bevel, wall = 0) {
  const shape = roundedOutline(new Shape(), width, depth, radius)
  if (wall) shape.holes.push(roundedOutline(new Path(), width - 2 * wall, depth - 2 * wall, radius - wall / 2))
  const geometry = new ExtrudeGeometry(shape, {
    depth: height, steps: 1, curveSegments: 3,
    bevelEnabled: bevel > 0, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel,
  })
  return geometry.rotateX(-Math.PI / 2)
}

// Each moving part is batched by material. Its merged geometry moves as a single group.
function batch(target, build) {
  const byMaterial = new Map()
  function part(geometry, material, x, y, z) {
    geometry.translate(x, y, z)
    if (!byMaterial.has(material)) byMaterial.set(material, [])
    byMaterial.get(material).push(geometry)
  }

  build({
    box: (material, w, h, d, x, y, z) => part(new BoxGeometry(w, h, d).toNonIndexed(), material, x, y, z),
    shell: (material, w, d, h, r, bevel, x, y, z, wall) =>
      part(roundedShell(w, d, h, r, bevel, wall), material, x, y, z),
    axle: (material, r, length, x, y, z) =>
      part(new CylinderGeometry(r, r, length, 8).toNonIndexed().rotateZ(Math.PI / 2), material, x, y, z),
  })

  for (const [material, shapes] of byMaterial) {
    const geometry = mergeGeometries(shapes)
    shapes.forEach((shape) => shape.dispose())
    target.add(new Mesh(geometry, material))
  }
}

export function createTransportCase() {
  const body = new Group()
  const lid = new Group()
  const pose = new Group()
  body.position.y = -0.49
  lid.position.set(0, 0.78, -1.17)
  pose.add(body)
  body.add(lid)

  const polymer = new MeshLambertMaterial({ color: '#343d3e' })
  const raised = new MeshLambertMaterial({ color: '#475352' })
  const rubber = new MeshLambertMaterial({ color: '#232a2b' })
  const metal = new MeshLambertMaterial({ color: '#8a9390' })
  const amber = new MeshLambertMaterial({ color: '#b68a4e' })
  const foam = new MeshLambertMaterial({ color: '#232931' })
  const foamCut = new MeshLambertMaterial({ color: '#13181c' })

  batch(body, ({ box, shell, axle }) => {
    // Molded tub, gasket channel, foam insert and recessed equipment pocket.
    shell(polymer, 3.62, 2.30, 0.19, 0.24, 0.05, 0, 0.10, 0)
    shell(polymer, 3.69, 2.37, 0.44, 0.23, 0.025, 0, 0.29, 0, 0.17)
    shell(rubber, 3.64, 2.32, 0.055, 0.22, 0.008, 0, 0.735, 0, 0.10)
    shell(foamCut, 3.27, 1.94, 0.03, 0.13, 0.008, 0, 0.34, 0)
    shell(foam, 3.27, 1.94, 0.27, 0.18, 0.015, 0, 0.36, 0, 0.25)

    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        shell(rubber, 0.38, 0.33, 0.36, 0.105, 0.035, side * 1.66, 0.095, end * 1.03)
        shell(raised, 0.41, 0.38, 0.18, 0.12, 0.022, side * 1.69, 0.47, end * 1.025)
        box(rubber, 0.50, 0.085, 0.39, side * 1.29, 0.062, end * 0.81)
      }
      for (const z of [-0.75, 0.75]) {
        box(raised, 0.115, 0.39, 0.18, side * 1.83, 0.45, z)
      }
      box(rubber, 0.038, 0.26, 1.23, side * 1.85, 0.41, 0)
      box(raised, 0.06, 0.055, 1.26, side * 1.86, 0.57, 0)
      box(raised, 0.06, 0.055, 1.26, side * 1.86, 0.25, 0)
      for (const z of [-0.28, 0.28]) {
        box(rubber, 0.18, 0.15, 0.12, side * 1.90, 0.44, z)
      }
      box(rubber, 0.13, 0.14, 0.65, side * 2.00, 0.44, 0)

      // Front latches and rear hinge knuckles.
      box(rubber, 0.35, 0.32, 0.13, side * 1.09, 0.58, 1.20)
      box(amber, 0.19, 0.20, 0.078, side * 1.09, 0.64, 1.28)
      box(metal, 0.16, 0.028, 0.022, side * 1.09, 0.58, 1.33)
      axle(raised, 0.098, 0.40, side * 1.17, 0.77, -1.19)
      axle(metal, 0.037, 0.45, side * 1.17, 0.77, -1.19)
    }
    box(rubber, 1.23, 0.29, 0.055, 0, 0.43, 1.195)
    for (const x of [-0.42, 0.42]) {
      box(raised, 0.16, 0.17, 0.28, x, 0.43, 1.29)
    }
    box(rubber, 0.93, 0.16, 0.13, 0, 0.40, 1.48)
    box(raised, 0.67, 0.075, 0.034, 0, 0.40, 1.55)
  })

  batch(lid, ({ box, shell, axle }) => {
    const centerZ = 1.17
    shell(polymer, 3.68, 2.35, 0.145, 0.24, 0.039, 0, 0.04, centerZ)
    shell(raised, 3.51, 2.18, 0.10, 0.24, 0.042, 0, 0.18, centerZ, 0.16)
    shell(rubber, 2.94, 1.66, 0.033, 0.15, 0.012, 0, 0.181, centerZ)
    shell(foam, 3.11, 1.87, 0.045, 0.17, 0.014, 0, -0.018, centerZ)
    for (const x of [-1.19, -0.75, 0.75, 1.19]) {
      box(polymer, 0.12, 0.055, 1.48, x, 0.231, centerZ)
    }
    for (const x of [-1.67, 1.67]) {
      for (const z of [0.17, 2.17]) {
        shell(rubber, 0.32, 0.29, 0.20, 0.10, 0.028, x, 0.085, z)
      }
    }
    for (const x of [-1.17, 1.17]) {
      axle(rubber, 0.078, 0.15, x, 0.015, -0.015)
    }
    for (const x of [-1.09, 1.09]) {
      box(raised, 0.27, 0.11, 0.095, x, 0.038, 2.38)
    }
    // Flush metal plate and fasteners on the lid.
    shell(metal, 0.71, 0.39, 0.02, 0.05, 0.009, 0, 0.224, 1.41)
    box(rubber, 0.49, 0.012, 0.25, 0, 0.254, 1.41)
    box(amber, 0.05, 0.01, 0.15, -0.15, 0.266, 1.41)
  })

  return { pose, lid }
}
