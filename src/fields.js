// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
// Keep the published Float32 image as the CPU field. Only a shader binding
// sees the filterable byte or half-float copy. Track distances stay float32.
import { DataTexture, DataUtils, FloatType, HalfFloatType, LinearFilter, RGBAFormat } from 'three'

const packed = Symbol('packed field')

export const fieldUpload = texture => texture?.[packed] ?? texture

/** The filterable copy of the samples, as bytes or half floats. */
export function packField(data, type, pixels = new (type === HalfFloatType ? Uint16Array : Uint8Array)(data.length)) {
  if (type === HalfFloatType) {
    for (let k = 0; k < data.length; k++) pixels[k] = DataUtils.toHalfFloat(data[k])
  } else {
    for (let k = 0; k < data.length; k++) pixels[k] = Math.round(255 * Math.max(0, Math.min(1, data[k])))
  }
  return pixels
}

export class FieldTexture extends DataTexture {
  // `pixels` are the packed samples if they exist already.
  constructor(data, width, height, type, pixels) {
    super(data, width, height, RGBAFormat, FloatType)
    if (type !== FloatType) {
      const Pixels = type === HalfFloatType ? Uint16Array : Uint8Array
      const t = this[packed] = new DataTexture(pixels ?? new Pixels(data.length), width, height, RGBAFormat, type)
      t.minFilter = t.magFilter = LinearFilter
    }
    if (pixels) {
      this[packed].needsUpdate = true
      super.needsUpdate = true
    } else this.needsUpdate = true
  }

  set needsUpdate(value) {
    const t = this[packed]
    if (value && t) {
      packField(this.image.data, t.type, t.image.data)
      t.needsUpdate = true
    }
    super.needsUpdate = value
  }

  clone() {
    const { data, width, height } = this.image
    const upload = fieldUpload(this)
    const clone = new FieldTexture(data.slice(), width, height, upload.type)
    // Texture.copy normally shares the source. Keep each field's own
    // writable samples and upload storage while copying sampler state.
    clone.copy({ ...this, source: clone.source })
    if (clone[packed]) clone[packed].copy({ ...upload, source: clone[packed].source })
    return clone
  }

  dispose() {
    this[packed]?.dispose()
    super.dispose()
  }
}

// A cover or a deposit can be replaced after the program was built.
export function shaderField(ref) {
  if (!ref || (ref.value != null && !ref.value[packed])) return ref
  return { get value() { return fieldUpload(ref.value) } }
}

export function shaderFields(uniforms) {
  const result = {}
  for (const key of Object.keys(uniforms)) result[key] = shaderField(uniforms[key])
  return result
}
