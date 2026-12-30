// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Compact only when an instance crosses a band boundary. The eye may move
// within a band without dirtying the placement, pigment or tissue buffers.
import { DoubleSide, Frustum, InstancedBufferAttribute, InstancedMesh, LOD, Matrix4, MeshStandardMaterial, Sphere } from 'three'
import { ownMaterial, ownerOf } from '../ownership.js'
import { blendLevels, grain, tissueGrain } from './grain.js'
import { bands } from './support.js'
import { tissueTexture } from './tissue.js'

export function litterLevels(ground) {
  const owner = ownerOf(ground.mesh.material), batches = [], materials = []
  owner.onRelease(() => {
    batches.length = 0
    materials.length = 0
    coated = plain = null
  })
  const frustum = new Frustum(), projection = new Matrix4(), sphere = new Sphere()
  let cull = false, fitted = false
  let wet = ground.uniforms.gWet.value, coated, plain, scale = 1

  const setWetness = ground.setWetness
  ground.setWetness = value => {
    setWetness(value)
    moisture(ground.uniforms.gWet.value)
  }

  function material(detailed, root, forms) {
    const m = new MeshStandardMaterial({ vertexColors: !forms, side: DoubleSide })
    const lifetime = ownMaterial(m)
    owner.onRelease(() => lifetime.release())
    const texture = detailed ? tissueTexture() : null
    lifetime.keep(texture, forms)
    m.onBeforeCompile = shader => {
      if (texture) tissueGrain(shader, texture, forms)
      else grain(shader)
      if (!root) blendLevels(shader)
    }
    const key = root ? 'root' : forms ? 'forest' : detailed ? 'tissue' : 'grain'
    m.customProgramCacheKey = () => 'litter-' + key
    materials.push(m)
    if (root) return m
    // Only the last level blends into the pigment underneath. Keep its
    // depth writes and a single pass so the reverse side cannot add light.
    const distant = m.clone()
    const tintOwner = ownerOf(distant)
    owner.onRelease(() => tintOwner.release())
    distant.transparent = true
    distant.forceSinglePass = true
    distant.customProgramCacheKey = () => 'litter-' + key + '-fade'
    distant.onBeforeCompile = shader => {
      if (texture) tissueGrain(shader, texture, forms)
      else grain(shader)
      blendLevels(shader, true)
    }
    materials.push(distant)
    return [m, m, distant]
  }

  function add(tile, forms) {
    const { tx, tz, items, kind, shapes } = tile
    const lod = new LOD()
    lod.name = 'grounds-' + kind
    lod.autoUpdate = false
    lod.position.set(tx, 0, tz)
    ground.group.add(lod)
    owner.onRelease(() => lod.removeFromParent())
    const detailed = shapes[0].attributes.blade.getX(0) >= 6
    const m = detailed ? coated ??= material(true, false, forms) : plain ??= material(false, false)
    const levels = []
    for (let i = 0; i < 3; i++) {
      const geo = shapes[i]
      const state = new InstancedBufferAttribute(new Float32Array(4 * items.length), 4)
      geo.setAttribute('litterState', state)
      const form = forms ? new InstancedBufferAttribute(new Float32Array(items.length), 1) : null
      if (form) geo.setAttribute('litterForm', form)
      const mesh = new InstancedMesh(geo, m[i], items.length)
      owner.local.push(mesh)
      // Cancel the LOD's centre so every shader sees bed-local coordinates.
      mesh.position.set(-tx, 0, -tz)
      mesh.receiveShadow = true
      mesh.visible = i === 0
      mesh.setColorAt(0, items[0].colour)
      // Keep the original 3.6 m threshold for whole-tile LOD queries.
      // Rendering selects individual pieces, including both sides of a fade.
      lod.addLevel(mesh, i ? bands[i][1] : 0)
      levels.push({ mesh, state, form, slots: new Int32Array(items.length).fill(-1) })
    }
    // Each plane is four coefficients. Store the three moisture keys
    // contiguously, without retaining a graph of temporary support records.
    const planes = new Float32Array(items.length * 36)
    const distance = new Float32Array(items.length)
    let margin = 0
    for (let i=0; i<items.length; i++) {
      const p = items[i]
      for (let j=0; j<3; j++) {
        const k = 36*i+12*j, pose = p.fit[j]
        planes.set(pose.dry, k)
        planes.set(pose.damp, k+4)
        planes.set(pose.wet, k+8)
        margin = Math.max(margin, p.length + Math.abs(pose.wet[3] - p.fit[0].dry[3]))
      }
      p.fit = null
    }
    const batch = { lod, items, levels, planes, distance }
    batches.push(batch)
    fill(batch, null)
    for (const { mesh } of levels) {
      mesh.computeBoundingSphere()
      // The dry envelope includes the movement of the supported wet pile.
      mesh.boundingSphere.radius += margin
    }
  }

  function planeAt(planes, k) {
    if (wet >= .5) k += 4
    return planes[k] + (wet < .5 ? 2*wet : 2*wet-1) * (planes[k+4] - planes[k])
  }
  function height(matrix, k, planes, offset) {
    for (let j = 0; j < 4; j++) matrix[k + 4*j + 1] = planeAt(planes, offset+j)
  }
  function fill(batch, eye) {
    const { items, levels, planes, distance } = batch
    if (eye) for (let i = 0; i < items.length; i++) {
      const p = items[i]
      const y = planeAt(planes, 36*i+3)
      if (cull) {
        sphere.center.set(p.cx, y, p.cz)
        sphere.radius = p.length * 1.65
        if (!frustum.intersectsSphere(sphere)) {
          distance[i] = Infinity
          continue
        }
      }
      distance[i] = (p.cx - eye.x) ** 2 + (p.cz - eye.z) ** 2 + (y - eye.y) ** 2
    }
    for (let level = 0; level < 3; level++) {
      const { mesh, state, form, slots } = levels[level]
      const inner = level ? bands[level-1][0] ** 2 : 0, outer = bands[level][1] ** 2
      const matrix = mesh.instanceMatrix.array
      let n = 0, dirty = false
      for (let i = 0; i < items.length; i++) {
        const p = items[i]
        if (eye && (distance[i] < inner || distance[i] > outer)) continue
        if (slots[n] !== i || n >= mesh.count || !fitted) {
          dirty = true
          slots[n] = i
          const k = n * 16
          matrix[k] = p.dx
          matrix[k+2] = p.dz
          matrix[k+8] = -p.dz * p.breadth / p.length
          matrix[k+10] = p.dx * p.breadth / p.length
          matrix[k+12] = p.cx
          matrix[k+14] = p.cz
          // All levels start from the common placement. Once a camera
          // selects a mesh, use its own fitted underside in the draw.
          height(matrix, k, planes, 36*i + (eye ? 12*level : 0))
          mesh.setColorAt(n, p.colour)
          if (form) form.setX(n, p.offsets[level])
          state.setXYZW(n, p.age, p.phase, level, planeAt(planes, 36*i+3))
        }
        n++
      }
      mesh.count = n
      if (eye) mesh.visible = n > 0
      if (dirty) {
        mesh.instanceMatrix.needsUpdate = true
        mesh.instanceColor.needsUpdate = true
        if (form) form.needsUpdate = true
        state.needsUpdate = true
      }
    }
  }

  function tint() {
    for (let i = 0; i < materials.length; i++) {
      const m = materials[i]
      m.roughness = .91 - .64 * wet
      m.color.setScalar(1 - .48 * wet)
      const node = ownerOf(m)?.node
      if (node) {
        node.roughness = m.roughness
        node.color.copy(m.color)
      }
    }
  }
  function moisture(value) {
    if (wet === value) return
    wet = value
    tint()
    for (let i = 0; i < batches.length; i++) {
      const { levels, planes } = batches[i]
      for (let j = 0; j < 3; j++) {
        const { mesh, slots, state } = levels[j]
        if (!mesh.count) continue
        for (let n = 0; n < mesh.count; n++) {
          const offset = 36*slots[n]
          height(mesh.instanceMatrix.array, 16*n, planes, offset + (fitted ? 12*j : 0))
          state.setW(n, planeAt(planes, offset+3))
        }
        mesh.instanceMatrix.needsUpdate = true
        state.needsUpdate = true
      }
    }
  }
  function update(eye, camera) {
    cull = !!(camera.projectionMatrix && camera.matrixWorldInverse)
    if (cull) {
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(ground.group.matrixWorld)
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth)
    }
    const a = ground.group.matrixWorld.elements
    const s = Math.sqrt(a[0]*a[0] + a[1]*a[1] + a[2]*a[2])
    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i]
      if (s !== scale) {
        batch.lod.levels[1].distance = bands[1][1] * s
        batch.lod.levels[2].distance = bands[2][1] * s
      }
      fill(batch, eye)
    }
    fitted = true
    scale = s
  }
  return { add, tint, update, root: () => material(false, true) }
}
