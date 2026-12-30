// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// A classic shader and its optional node adapter have one lifetime.
// Clones retain texture inputs, never the owner's geometry or relief pass.
const owners = new WeakMap()

export const ownerOf = material => owners.get(material)
export const copyHost = Symbol('copy host')

export function checkHost(material) {
  if (!material?.isMaterial) throw new TypeError('Expected a Three.js material')
}

export function ownMaterial(source, borrowed = false, previous) {
  return owners.get(source) ?? new MaterialOwner(source, borrowed, previous)
}

// A mask, cover or surface callback may throw before the factory returns
// its dispose handle. Register each resource with the material as it is made.
export function buildWithMaterial(options, build) {
  let owner
  function acquire(source, borrowed) {
    owner = ownMaterial(source, borrowed)
    return owner
  }
  try { return build(options, acquire) }
  catch (error) {
    owner?.release()
    throw error
  }
}

class MaterialOwner {
  constructor(source, borrowed, previous) {
    this.source = source
    this.originalClone = source.clone
    this.bindings = []
    this.local = []
    this.shared = previous?.shared ?? { users: new Set(), textures: new Set() }
    this.shared.users.add(this)
    this.bind(source, borrowed, ['onBeforeCompile', 'customProgramCacheKey', 'clone'])
    Object.defineProperty(source, 'clone', { configurable: true, writable: true, value: () => this.clone() })
  }

  bind(material, borrowed, keys) {
    const saved = borrowed && keys.map(key => [key, Object.getOwnPropertyDescriptor(material, key)])
    const listener = () => this.release(material)
    const listeners = material._listeners
    this.bindings.push({ material, saved, listener, hadEvents: !!listeners, hadDispose: !!listeners?.dispose })
    owners.set(material, this)
    material.addEventListener('dispose', listener)
  }

  keep(...textures) {
    for (const texture of textures) if (texture) this.shared.textures.add(texture)
  }

  replace(previous, texture) {
    this.keep(texture)
    if (this.shared.textures.delete(previous)) previous.dispose()
  }

  // Cover and quality change the shader for every user of the same fields.
  // Each copy still builds its own furrows and shadow inputs.
  invalidate() {
    for (const owner of this.shared.users) {
      owner.source.needsUpdate = true
      owner.refresh?.()
    }
  }

  onRelease(dispose) {
    this.local.push({ dispose })
  }

  clone() {
    const raw = this.originalClone.call(this.source)
    const copy = ownMaterial(raw, false, this)
    // A working relief grid and its samplers belong to a particular mesh.
    const base = this.base ?? this.source
    raw.onBeforeCompile = base.onBeforeCompile
    raw.customProgramCacheKey = base.customProgramCacheKey
    if (this.field) {
      copy.field = this.field
      copy.field.users++
      copy.updateHooks()
    }
    return raw
  }

  setFurrows(uniforms, apply) {
    const old = this.field
    if (old?.users === 1) {
      // Keep references held by an already compiled material.
      const mask = old.uniforms.fieldMask.value
      for (const key in uniforms) old.uniforms[key].value = uniforms[key].value
      this.updateHooks()
      mask?.dispose()
    } else {
      if (old) old.users--
      this.field = { users: 1, uniforms, apply }
      this.updateHooks()
    }
  }

  // Rebuild the two optional layers in the same order, even when furrows
  // are installed after the depth pass or while it is disabled.
  updateHooks() {
    const { source, field } = this
    const depth = this.depth?.enabled ? this.depth : null
    const base = this.base ??= {
      onBeforeCompile: source.onBeforeCompile,
      customProgramCacheKey: source.customProgramCacheKey,
    }
    if (!field && !depth) {
      Object.assign(source, base)
      this.base = null
    } else {
      source.onBeforeCompile = (shader, renderer) => {
        base.onBeforeCompile.call(source, shader, renderer)
        field?.apply(shader, field.uniforms)
        depth?.apply(shader, renderer)
      }
      source.customProgramCacheKey = () => base.customProgramCacheKey.call(source) +
        (field ? '|' + base.onBeforeCompile + '|ploughland' + (field.uniforms.fieldMask.value ? '-mask' : '') : '') +
        (depth?.suffix ?? '')
    }
    source.needsUpdate = true
  }

  release(caller) {
    if (this.released) return
    this.released = true
    // Restore the mesh while the adapter still exists. Unlink both sides
    // before disposing either, since Three dispatches dispose synchronously.
    this.depth?.dispose()
    for (const { material, listener, saved, hadEvents, hadDispose } of this.bindings) {
      material.removeEventListener('dispose', listener)
      owners.delete(material)
      if (!saved) continue
      // EventDispatcher leaves empty arrays behind after the last removal.
      const events = material._listeners
      if (!hadDispose && events?.dispose?.length === 0) delete events.dispose
      if (!hadEvents && events && !Object.keys(events).length) delete material._listeners
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(material, name, descriptor)
        else delete material[name]
      }
      material.needsUpdate = true
    }
    for (const resource of this.local) resource?.dispose()
    if (this.field && --this.field.users === 0) this.field.uniforms.fieldMask.value?.dispose()
    this.shared.users.delete(this)
    if (!this.shared.users.size) {
      for (const texture of this.shared.textures) texture.dispose()
      this.shared.textures.clear()
    }
    for (const { material, saved } of this.bindings) if (!saved && material !== caller) material.dispose()
    this.bindings.length = this.local.length = 0
  }
}
