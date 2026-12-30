// GroundsJS, https://github.com/maxliebscher/GroundsJS
// SPDX-FileCopyrightText: 2026 Max Liebscher
// SPDX-License-Identifier: Apache-2.0
import { REVISION } from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  Fn, If, attribute, cameraViewMatrix, highpModelViewMatrix, modelWorldMatrix, clamp, dFdx, dFdy, dot, float, max, mix,
  normalViewGeometry, ivec2, normalWorldGeometry, positionLocal, positionView, varying, smoothstep, texture, textureLoad, uniform, vec2, vec3, vec4,
} from 'three/tsl'
import { cover } from '../snow/cover.js'
import { preferSun } from '../lighting.js'

// r185 publishes InstancedMesh edits to a private interleaved view
// after uploading its attributes. Mirror the pending ranges at the
// observer boundary so the very first camera sees the current positions.
// Three moved this synchronization earlier in r186.
export function syncMatrices(material) {
  if (REVISION !== '185' || Object.hasOwn(material, 'setupObserver')) return
  const setup = material.setupObserver
  material.setupObserver = function (builder) {
    const observer = setup.call(this, builder), check = observer.needsRefresh
    observer.needsRefresh = function (item, frame) {
      const source = item.object.instanceMatrix
      if (source) {
        const buffers = item.getVertexBuffers()
        for (let i = 0; i < buffers.length; i++) {
          const view = buffers[i]
          if (view === source || view.array !== source.array || view.version === source.version) continue
          view.clearUpdateRanges()
          for (let j = 0; j < source.updateRanges.length; j++) view.updateRanges.push(source.updateRanges[j])
          view.version = source.version
        }
      }
      return check.call(this, item, frame)
    }
    return observer
  }
}

// Read the renderer's unshadowed colour, including the live intensity.
// The baked scatter already accounts for occlusion in the snow.
function solarSource(builder) {
  if (!builder.lightsNode || builder.renderer.lighting?.enabled === false) return
  let sun
  for (const light of builder.lightsNode.getLights()) if (preferSun(light, sun)) sun = light
  if (!sun) return
  const key = builder.lightsNode.getLightNodes(builder).find(node => node.light === sun)
  if (key) return clamp(key.baseColorNode ?? key.colorNode, 0, 1)
}

function finish({ sun, colour, grain, light, state, pivot, texturePhase, chartPhase, localAxes, bounce, loose = false, lifted = false }, solid) {
  const material = new MeshStandardNodeMaterial({ color: solid ? 0xf3faff : 0xe7f0f7, roughness: loose ? .965 : solid ? .78 : .81, vertexColors: loose })
  // Three cannot discover the maps captured by the lighting hooks below
  // when hashing the material's public node properties.
  const key = material.customProgramCacheKey
  material.customProgramCacheKey = function () { return key.call(this) + ':rime:' + this.id }
  if (solid || loose) syncMatrices(material)
  // A sleeping clump still needs a fresh per-object view when the
  // camera moves. Expose that dependency to Three's material observer.
  const setup = material.setup
  material.setup = function (builder) {
    builder.context.modelViewMatrix ??= highpModelViewMatrix
    return setup.call(this, builder)
  }
  const direction = uniform(sun), tint = uniform(colour), axes = uniform(localAxes)
  const offset = uniform(pivot), grid = uniform(chartPhase), pore = uniform(texturePhase)
  const at = modelWorldMatrix.element(3).xyz.sub(vec3(offset.x, 0, offset.y))
  const p = varying(modelWorldMatrix.mul(vec4(positionLocal, 0)).xyz.add(at))
  const base = normalWorldGeometry
  const mark = state && !solid ? attribute('groundState', 'vec4').y : float(0)
  const uv = vec2(dot(p.xz, axes.xy), dot(p.zx, axes.xy.mul(vec2(1, -1)))).add(axes.zw)
  const gap = uv.sub(.5).abs()
  const clear = uniform(light.clear)
  const local = mix(texture(light.map, uv), clear, smoothstep(.44, .499, max(gap.x, gap.y)))
  const height = lifted ? attribute('tmLift', 'float') : null
  const flux = lifted ? mix(local, clear, smoothstep(.003, .042, height).mul(.57)) : local
  // A vanishing solar bisector contributes no energy.
  const unit = v => v.mul(max(dot(v, v), 1e-10).inverseSqrt())
  const eye = unit(cameraViewMatrix.transpose().mul(vec4(positionView.negate(), 0)).xyz)
  const halfway = unit(direction.add(eye))
  let flash, value = float(1)
  if (solid) {
    flash = clamp(dot(halfway, base), 0, 1).pow(2690).mul(4.9)
  } else if (loose) {
    // The pore pattern turns with the fractured surface. Dull compacted
    // faces return diffuse light without the flashes of isolated plates.
    const site = attribute('position', 'vec3').mul(.19).add(vec3(.16, .64, .13))
    const cut = attribute('normal', 'vec3')
    const part = cut.mul(cut)
    const w = part.div(max(1e-8, dot(part, vec3(1))))
    const puff = texture(grain, site.zy).mul(w.x).add(texture(grain, site.xz).mul(w.y)).add(texture(grain, site.xy).mul(w.z))
    const roof = clamp(base.y.mul(.236).add(.788).add(dot(base, direction).mul(.233)), .49, 1.12)
    value = puff.b.sub(.5).mul(.81).add(1.077).mul(roof)
    flash = float(0)
  } else {
    const w = base.mul(base), w4 = w.mul(w)
    const a = w4.div(dot(w4, vec3(1)))
    const fine = p.mul(26.93).add(vec3(.145, .54, .82)).add(vec3(pore.x, 0, pore.y))
    const dust = texture(grain, fine.zy).mul(a.x).add(texture(grain, fine.xz).mul(a.y)).add(texture(grain, fine.xy).mul(a.z))
    const q = p.mul(10.77).add(vec3(pore.z, 0, pore.w)), chart = p.xz
    const x = texture(grain, q.zy), y = texture(grain, q.xz), z = texture(grain, q.xy)
    const small = x.mul(a.x).add(y.mul(a.y)).add(z.mul(a.z)), large = mix(vec4(.5), texture(grain, chart.mul(3.64).add(grid.xy)), a.y)
    const slope = vec3(0, x.g.sub(.5), x.r.sub(.5)).mul(a.x)
      .add(vec3(y.r.sub(.5), 0, y.g.sub(.5)).mul(a.y))
      .add(vec3(z.r.sub(.5), z.g.sub(.5), 0).mul(a.z))
      .add(vec3(large.r.sub(.5), 0, large.g.sub(.5)).mul(.49))
      .add(vec3(dust.r.sub(.5), dust.b.sub(.5), dust.g.sub(.5)).mul(.61))
    material.normalNode = normalViewGeometry.add(cameraViewMatrix.mul(vec4(slope, 0)).xyz.mul(
      float(.46).sub(mark.mul(.18)))).normalize()
    material.roughnessNode = float(.85).sub(mark.mul(.32))
    value = small.b.sub(.5).mul(.34).add(large.b.sub(.5).mul(.128)).add(dust.b.sub(.5).mul(.28)).add(1)
    function image(level) {
      const width = level.exp2(), jump = grid.zw.div(width).floor()
      const cell = chart.mul(627).add(grid.zw.sub(jump.mul(width))).div(width)
      const id = cell.floor().add(jump).add(vec2(29, 67).mul(level))
      const code = textureLoad(grain, ivec2(id).bitAnd(ivec2(255)), 0)
      const local = cell.fract().sub(.5).add(code.ba.sub(.5).mul(.32))
      const tilt = code.rg.sub(.5).mul(1.57)
      const plane = unit(base.add(vec3(tilt.x, .08, tilt.y)))
      const miss = dot(plane, halfway).oneMinus()
      const alignment = max(0, miss.mul(float(610).sub(level.mul(36))).oneMinus())
      const area = max(0, dot(local, local).mul(7.2).oneMinus())
      return alignment.mul(alignment).mul(area).mul(area)
    }
    flash = Fn(() => {
      const pixel = max(dFdx(chart).length(), dFdy(chart).length())
      const level = clamp(max(1, pixel.mul(1870)).log2(), 0, 6).toVar()
      const spot = float(0).toVar()
      // A pore can tilt the unnormalised normal by at most .79 in xz.
      // Even at the widest flash, |sin(angle)| * length is below .136.
      // Reject impossible alignments before fetching either facet.
      const offset = halfway.xz.mul(base.y.add(.08)).sub(base.xz.mul(halfway.y))
      const reach = halfway.y.abs().mul(.79).add(.136)
      If(level.lessThan(6).and(dot(offset, offset).lessThan(reach.mul(reach))), () => {
        spot.assign(image(level.floor()))
        If(level.greaterThan(0), () => {
          spot.assign(mix(spot, image(level.floor().add(1)), level.fract()))
        })
        spot.mulAssign(float(11.7).mul(a.y).mul(smoothstep(1.8, 6, level).oneMinus()).mul(mark.mul(.57).oneMinus()))
      })
      return spot
    })()
  }
  const model = material.setupLightingModel
  material.setupLightingModel = function (builder) {
    const response = model.call(this, builder), start = response.start, finish = response.finish
    let source
    response.start = function (b) {
      start.call(this, b)
      source = solarSource(b)
      if (!source) return
      const { directDiffuse, directSpecular } = b.context.reflectedLight
      const gate = smoothstep(.003, .064, dot(directDiffuse, vec3(.33333)))
      directSpecular.addAssign(tint.mul(source).mul(flash).mul(gate))
      directSpecular.mulAssign(flux.a)
      directDiffuse.mulAssign(flux.a)
    }
    response.finish = function (b) {
      finish.call(this, b)
      const light = b.context.outgoingLight
      if (!source) {
        light.mulAssign(value)
        return
      }
      if (bounce) {
        const top = max(0, base.y).mul(solid ? .083 : .161).add(solid ? .037 : .148)
        light.addAssign(tint.mul(source).mul(vec3(...bounce).add(flux.a.mul(top))))
      }
      light.assign(light.mul(flux.a.mul(.406).add(.394)).add(flux.rgb.mul(source)).mul(value))
      if (lifted) {
        const forward = smoothstep(.36, .91, dot(direction, eye).negate())
        const flight = smoothstep(.001, .023, height)
        const interior = dot(direction, base).mul(.5).add(.5).mul(.22).add(.187)
        const transmission = forward.mul(interior).mul(flight).mul(flux.a.mul(.27).add(.73)).mul(value)
        light.addAssign(source.mul(mix(tint, vec3(.76, .93, 1.13), .73)).mul(transmission))
      }
    }
    return response
  }
  return material
}

export function createSnowSurface(options) { return cover(options, finish) }
