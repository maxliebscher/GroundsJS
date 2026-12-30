// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { Box2, DataTexture } from 'three'

// One resident, non-mipped RGBA8 map. All region descriptors live as long
// as the cover. The GL fallback and the native backend have different
// texture owners in the common renderer (Three r185-r188).
export function transfer(texture) {
  const box = new Box2(), { data, width } = texture.image
  const destination = { texture: null, origin: { x: 0, y: 0 } }
  const span = { width: 0, height: 0 }, layout = { bytesPerRow: width * 4, offset: 0 }
  const saved = new Array(6), wanted = [width, 1, false, false, 0, 0], defaults = [0, 4, false, false, 0, 0]
  const keys = new Array(6)
  let renderer, source, backend, gl, state, oldType, oldTexture
  function upload(next) {
    // Defer CPU-only uploads until the first draw. Mark a renderer as
    // resident only after it has accepted the whole texture.
    texture.needsUpdate = true
    next?.initTexture(texture)
    renderer = next
    backend = next?.backend
    destination.texture = null
    gl = backend?.gl
    state = backend?.state
    if (backend?.isWebGLBackend && gl) {
      keys[0] = gl.UNPACK_ROW_LENGTH
      keys[1] = gl.UNPACK_ALIGNMENT
      keys[2] = gl.UNPACK_FLIP_Y_WEBGL
      keys[3] = gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL
      keys[4] = gl.UNPACK_SKIP_PIXELS
      keys[5] = gl.UNPACK_SKIP_ROWS
    } else if (renderer && !backend) {
      // The unbound source owns its version, but shares the CPU bytes.
      source ??= new DataTexture(data, width, texture.image.height)
    }
  }
  function attach(next) {
    if (!next || next === renderer) return false
    upload(next)
    return true
  }
  function begin(next) {
    if (!next || renderer !== next) return false
    if (!backend) return typeof renderer.copyTextureToTexture === 'function'
    // If an adapter lacks the resident handle, use the public full upload.
    const handle = backend.get?.(texture)
    if (backend.isWebGPUBackend) {
      if (!handle?.texture || !backend.device?.queue?.writeTexture) return false
      destination.texture = handle.texture
    } else if (backend.isWebGLBackend) {
      if (!handle?.textureGPU || !gl || !state?.parameters || !state.currentBoundTextures) return false
      const old = state.currentBoundTextures[state.currentTextureSlot]
      oldTexture = old?.texture
      oldType = old?.type
      for (let i = 0; i < keys.length; i++) saved[i] = state.parameters[keys[i]] ?? defaults[i]
      try {
        state.bindTexture(gl.TEXTURE_2D, handle.textureGPU)
        for (let i = 0; i < keys.length; i++) state.pixelStorei(keys[i], wanted[i])
      } catch (error) {
        end()
        throw error
      }
    } else return false
    return true
  }
  function send(x, y, w, h) {
    if (!backend) {
      box.min.set(x, y)
      box.max.set(x + w, y + h)
      renderer.copyTextureToTexture(source, texture, box, box.min)
    } else if (backend.isWebGPUBackend) {
      destination.origin.x = x
      destination.origin.y = y
      layout.offset = (y * width + x) * 4
      span.width = w
      span.height = h
      backend.device.queue.writeTexture(destination, data, layout, span)
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data, (y * width + x) * 4)
    }
  }
  function end() {
    if (backend?.isWebGLBackend) {
      for (let i = 0; i < keys.length; i++) state.pixelStorei(keys[i], saved[i])
      if (oldType !== gl.TEXTURE_2D) state.unbindTexture()
      if (oldType !== undefined) state.bindTexture(oldType, oldTexture)
      oldTexture = undefined
    }
  }
  function dispose() {
    source?.dispose()
    destination.texture = null
    renderer = source = backend = gl = state = oldTexture = undefined
  }
  return { attach, upload, begin, send, end, dispose }
}
