// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import {
  BoxGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group,
  Matrix4, Mesh, MeshStandardMaterial, Quaternion, TorusGeometry, Vector3
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

const rubber = 0x191d21, graphite = 0x293340, iron = 0x586673, brass = 0xe9a33e, paint = 0x13626a
// Changed: match the angular frequency of the field's tyre stamp.
const blocks = 21, radius = blocks / 49.5, width = 0.294

// A small hardtop utility truck. Bake the static parts and a single tread
// assembly once. Only hubs, suspension height and steering move at runtime.
function batch() {
  const parts = []
  function add(shape, colour, x, y, z, ax = 0, ay = 0, az = 0) {
    const g = shape.index ? shape.toNonIndexed() : shape
    if (g !== shape) shape.dispose()
    g.deleteAttribute('uv')
    const n = g.attributes.position.count, c = new Color(colour), data = new Float32Array(3 * n)
    for (let i = 0; i < n; i++) c.toArray(data, i * 3)
    g.setAttribute('color', new Float32BufferAttribute(data, 3))
    g.rotateX(ax); g.rotateY(ay); g.rotateZ(az); g.translate(x, y, z); parts.push(g)
  }
  function box(colour, x, y, z, w, h, d, r = 0, tilt = 0) {
    add(r ? new RoundedBoxGeometry(w, h, d, 2, r) : new BoxGeometry(w, h, d), colour, x, y, z, tilt)
  }
  function pipe(colour, r, x1, y1, z1, x2, y2, z2) {
    const d = new Vector3(x2 - x1, y2 - y1, z2 - z1)
    const shape = new CylinderGeometry(r, r, d.length(), 9)
    shape.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()))
    add(shape, colour, (x1 + x2) / 2, (y1 + y2) / 2, (z1 + z2) / 2)
  }
  function finish() {
    const g = mergeGeometries(parts)
    for (const part of parts) part.dispose()
    return g
  }
  return { add, box, pipe, finish }
}
// Roll the fender lip along the wheel opening instead of building a flat
// shelf above the tyre. The closed cab narrows and rakes back at the roof.
function arch(r, w, depth) {
  const g = new BoxGeometry(w, depth, 1, 1, 1, 32), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = p.getZ(i) * 2.94, d = r + p.getY(i)
    p.setXYZ(i, p.getX(i), d * Math.cos(a), d * Math.sin(a))
  }
  g.computeVertexNormals()
  return g
}
function cab() {
  const g = new RoundedBoxGeometry(1.364, 0.716, 1.354, 3, 0.082), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.358
    p.setX(i, p.getX(i) * (1 - t * 0.134))
    p.setZ(i, p.getZ(i) * (1 - t * 0.34) - t * 0.115)
  }
  g.computeVertexNormals()
  return g
}
function chassis() {
  const { add, box, pipe, finish } = batch()
  box(rubber, 0, 0.414, 0, 1.24, 0.204, 2.88, 0.062)
  box(paint, 0, 0.621, 0, 1.37, 0.27, 3.04, 0.055)
  box(paint, 0, 0.907, 0.928, 1.4, 0.37, 1.16, 0.075)
  box(graphite, 0, 0.942, 1.51, 0.78, 0.257, 0.046, 0.02)
  for (let i = -3; i <= 3; i++) box(iron, i * 0.093, 0.94, 1.54, 0.023, 0.197, 0.012)
  box(graphite, 0, 0.51, 1.56, 1.74, 0.16, 0.186, 0.042)
  box(graphite, 0, 0.515, -1.59, 1.74, 0.16, 0.186, 0.042)
  box(paint, 0, 0.891, -1.445, 1.42, 0.42, 0.16, 0.035)
  box(graphite, 0, 0.81, -1.546, 0.64, 0.17, 0.043, 0.019)
  box(0xe4ddbc, 0, 0.81, -1.57, 0.43, 0.115, 0.018)
  for (const s of [-1, 1]) {
    const x = 0.668 * s
    box(paint, x, 0.88, -0.56, 0.139, 0.455, 1.73, 0.041)
    box(brass, s * 0.737, 1.029, -0.56, 0.009, 0.036, 1.65)
    box(iron, s * 0.732, 0.946, -0.31, 0.034, 0.038, 0.164, 0.01)
    box(rubber, s * 0.739, 0.837, -0.452, 0.007, 0.45, 0.009)
    pipe(iron, 0.044, x * 1.21, 0.414, -0.55, x * 1.21, 0.414, 0.55)
    for (const z of [-0.38, 0.38]) pipe(graphite, 0.04, x, 0.414, z, x * 1.21, 0.414, z)
    pipe(paint, 0.041, x, 1.095, 0.409, x * 0.925, 1.771, 0.184)
    pipe(paint, 0.046, x, 1.081, -0.917, x * 0.925, 1.776, -0.85)
    pipe(graphite, 0.029, x, 1.081, -0.477, x * 0.925, 1.784, -0.477)
    pipe(graphite, 0.021, x, 1.156, 0.278, s * 0.84, 1.256, 0.269)
    box(graphite, s * 0.858, 1.298, 0.26, 0.184, 0.12, 0.082, 0.036)
    box(0x869faa, s * 0.858, 1.298, 0.219, 0.153, 0.092, 0.012, 0.006)
    box(0xf03522, x * 0.82, 0.92, -1.541, 0.179, 0.14, 0.055, 0.023)
    box(brass, x * 0.82, 1.028, -1.541, 0.179, 0.053, 0.055, 0.015)
    add(new CylinderGeometry(0.103, 0.103, 0.08, 24), 0xffedc1, s * 0.527, 0.92, 1.515, Math.PI / 2)
    for (const z of [-1.025, 1.025]) {
      add(arch(0.497, 0.327, 0.059), graphite, s * 0.8, radius, z)
      add(arch(0.52, 0.05, 0.028), paint, s * 0.928, radius, z)
      pipe(rubber, 0.073, 0, radius, z, x, radius, z)
    }
  }
  box(paint, 0, 1.084, -0.25, 1.426, 0.078, 1.405, 0.037)
  box(rubber, 0, 1.763, -0.321, 1.356, 0.052, 1.199, 0.025)
  box(0xe1d4b7, 0, 1.822, -0.321, 1.389, 0.112, 1.23, 0.055)
  for (const z of [-0.67, 0.041]) {
    for (const x of [-0.521, 0.521]) box(graphite, x, 1.888, z, 0.087, 0.075, 0.134, 0.019)
    pipe(iron, 0.021, -0.667, 1.93, z, 0.667, 1.93, z)
  }
  // Rear carrier and spare, with a retaining plate and three studs.
  box(graphite, 0, 1.056, -1.556, 0.19, 0.483, 0.181, 0.031)
  add(new TorusGeometry(0.318, 0.104, 14, 48), rubber, 0, 1.108, -1.67)
  add(new CylinderGeometry(0.224, 0.224, 0.164, 36), iron, 0, 1.108, -1.67, Math.PI / 2)
  add(new CylinderGeometry(0.12, 0.157, 0.074, 24), graphite, 0, 1.108, -1.76, -Math.PI / 2)
  for (let i = 0; i < 3; i++) {
    const t = i * 2 * Math.PI / 3
    pipe(brass, 0.018, 0.081*Math.cos(t), 1.108+0.081*Math.sin(t), -1.796, 0.081*Math.cos(t), 1.108+0.081*Math.sin(t), -1.822)
  }
  box(brass, -0.22, 0.921, -1.014, 0.556, 0.33, 0.46, 0.042)
  for (const x of [-0.403, -0.053]) box(graphite, x, 0.921, -1.014, 0.056, 0.347, 0.47)
  box(graphite, 0.361, 0.964, -1.022, 0.38, 0.406, 0.446, 0.04)
  return finish()
}
function tyre() {
  const { add, finish } = batch()
  add(new CylinderGeometry(0.39, 0.39, 0.271, 32), rubber, 0, 0, 0, 0, 0, Math.PI / 2)
  for (const side of [-1, 1]) {
    add(new TorusGeometry(0.305, 0.087, 9, 36), rubber, side * 0.06, 0, 0, 0, Math.PI / 2)
    add(new CylinderGeometry(0.233, 0.233, 0.037, 32), iron, side * 0.139, 0, 0, 0, 0, Math.PI / 2)
    add(new CylinderGeometry(0.12, 0.158, 0.057, 12), graphite, side * 0.165, 0, 0, 0, 0, Math.PI / 2)
    for (let k = 0; k < 8; k++) {
      const t = k * Math.PI / 4
      add(new CylinderGeometry(0.027, 0.027, 0.025, 10), rubber, side * 0.151, Math.cos(t) * 0.183, Math.sin(t) * 0.183, 0, 0, Math.PI / 2)
    }
    // Wrap each chevron over the tyre, including the offset of the two
    // halves. The field uses sin((travel - .72*abs(u) + bias)*49.5).
    for (let k = 0; k < blocks; k++) {
      const lug = new BoxGeometry(width / 2, 0.036, 0.068, 4, 1, 3)
      const p = lug.attributes.position
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) + side * width / 4, r = radius - 0.018 + p.getY(i)
        const a = (k * 2 + 0.5) * Math.PI / blocks + (Math.abs(x) * 0.72 - (side > 0 ? 0.021 : 0) - p.getZ(i)) / radius
        p.setXYZ(i, x, -r * Math.cos(a), r * Math.sin(a))
      }
      lug.computeVertexNormals()
      add(lug, k % 5 ? 0x252928 : 0x2a2e2e, 0, 0, 0)
    }
  }
  return finish()
}

export function makeVehicle() {
  const root = new Group(), material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.14 })
  const body = new Mesh(chassis(), material), wheel = tyre(), wheels = []
  const glass = new Mesh(cab(), new MeshStandardMaterial({ color: 0x243b45, roughness: 0.18, metalness: 0.22 }))
  glass.position.set(0, 1.423, -0.253)
  glass.castShadow = glass.receiveShadow = body.castShadow = body.receiveShadow = true
  root.add(body, glass)
  for (let i = 0; i < 4; i++) {
    const hub = new Mesh(wheel.clone(), material)
    hub.castShadow = hub.receiveShadow = true; root.add(hub)
    wheels.push({ id: i + 1, kind: 'truck', occupied: true, radius, width, hub, front: i < 2,
      side: i % 2 ? 0.784 : -0.784, longitudinal: i < 2 ? 1.025 : -1.025, travel: 0,
      position: new Vector3(), center: new Vector3(), up: new Vector3(0, 1, 0), axle: new Vector3(), forward: new Vector3(),
      angularSpeed: 0, stamp: new Vector3() })
  }
  const basis = new Matrix4(), inverse = new Quaternion(), left = new Vector3()
  function visit(fn) { for (let i = 0; i < 4; i++) fn(wheels[i]) }
  // Wet ridges can be higher than the centre of the contact patch. Flex
  // only the lug crowns, in world vertical, then release them on rotation.
  const rest = wheel.attributes.position, crown = [], point = new Vector3(), vertical = new Vector3()
  for (let i = 0; i < rest.count; i++) {
    if (Math.hypot(rest.getY(i), rest.getZ(i)) > radius - 0.001) crown.push(i)
  }
  function flex(w, ground) {
    const p = w.hub.geometry.attributes.position, m = w.hub.matrixWorld
    const angle = w.travel / radius, a = Math.cos(angle), b = Math.sin(angle)
    vertical.set(m.elements[1], m.elements[5], m.elements[9])
    for (const i of crown) {
      const x = rest.getX(i), y = rest.getY(i), z = rest.getZ(i)
      p.setXYZ(i, x, y, z)
      if (a*y - b*z > 0.026 - radius) continue
      point.set(x, y, z).applyMatrix4(m)
      const dy = ground.at(point.x, point.z) - point.y
      const extension = Math.abs(a*z + b*y) < 0.034 ? 0.016 : 0
      const shift = Math.max(-extension, Math.min(0.022, dy))
      p.setXYZ(i, x + shift*vertical.x, y + shift*vertical.y, z + shift*vertical.z)
    }
    p.needsUpdate = true
  }
  function pose(s, ground) {
    const front = (wheels[0].position.y + wheels[1].position.y) / 2, rear = (wheels[2].position.y + wheels[3].position.y) / 2
    const cross = (wheels[1].position.y + wheels[3].position.y - wheels[0].position.y - wheels[2].position.y) / 2
    s.pitch = Math.asin(Math.max(-0.88, Math.min(0.88, (rear - front) / 2.05)))
    root.position.set(s.x, (front + rear) / 2, s.z)
    s.roll = -Math.asin(Math.max(-0.86, Math.min(0.86, cross / (1.568 * Math.cos(s.pitch)))))
    root.rotation.set(s.pitch, Math.PI - s.heading, s.roll, 'YXZ')
    root.updateMatrixWorld(true)
    inverse.copy(root.quaternion).invert()
    for (let i = 0; i < 4; i++) {
      const w = wheels[i]
      root.worldToLocal(w.hub.position.copy(w.center))
      basis.makeBasis(left.copy(w.axle).negate(), w.up, w.forward)
      w.hub.quaternion.setFromRotationMatrix(basis).premultiply(inverse)
      w.hub.rotateX(w.travel / w.radius)
    }
    root.updateMatrixWorld(true)
    if (ground) for (const w of wheels) flex(w, ground)
    s.origin.set(0.34, 0.36, -0.023).applyMatrix4(root.matrixWorld)
  }
  return { root, wheels, pose, visit }
}
